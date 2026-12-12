import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import MailComposer from "nodemailer/lib/mail-composer";
import nodemailer from "nodemailer";
import { z } from "zod";
import { getConfig } from "@/lib/config";
import { errorResponse, guard, HttpError, jsonResponse, SessionGone } from "@/lib/mail/errors";
import { findSpecial, listFolders, resolveFolder, SPECIAL } from "@/lib/mail/folders";
import { htmlToText, sanitizeOutgoingHtml } from "@/lib/mail/html";
import { listAttachments, loadMessage } from "@/lib/mail/message";
import { withMailbox } from "@/lib/mail/pool";
import { canSend, claimSend, finishSend, recordSend, releaseSend, sendsUsed } from "@/lib/mail/send-limit";
import type { SendResult } from "@/lib/mail/types";
import { getCredentials } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const addr = z.string().trim().email().max(254);
const ref = z.object({ folder: z.string().min(1).max(500), uid: z.number().int().positive() });
const payload = z.object({
  clientId: z.string().min(8).max(100),
  to: z.array(addr).max(500),
  cc: z.array(addr).max(500).default([]),
  bcc: z.array(addr).max(500).default([]),
  subject: z.string().max(998).default(""),
  html: z.string().max(2_000_000),
  inReplyTo: z.string().max(998).optional(),
  references: z.array(z.string().max(998)).max(50).default([]),
  replyTo: ref.optional(), // message being answered: gets the \Answered flag
  forwardOf: ref.optional(), // message whose attachments are carried along
});

// Executable/script types are refused outright; Hostinger would likely bounce them anyway.
const BLOCKED_EXT = /\.(exe|scr|bat|cmd|com|pif|vbs|vbe|js|jse|wsf|wsh|msi|msp|jar|ps1|lnk|hta|cpl|reg|dll)$/i;
const cleanName = (n: string) => n.replace(/[\r\n"\\/<>:|?*\x00-\x1f]/g, "_").slice(0, 180) || "attachment";
const mb = (b: number) => `${Math.round(b / 1024 / 1024)} MB`;

type OutAttachment = { filename: string; content: Buffer; contentType: string };

function smtpFailure(e: unknown): HttpError {
  const err = e as { code?: string; responseCode?: number; rejected?: string[] };
  if (err.code === "EAUTH") return new HttpError(502, "The mail server rejected your sign-in. Sign out and sign in again.");
  if (err.code === "EENVELOPE") {
    const bad = err.rejected?.length ? ` (${err.rejected.slice(0, 3).join(", ")})` : "";
    return new HttpError(422, `The mail server rejected one or more recipient addresses${bad}.`);
  }
  if (err.responseCode === 552 || err.responseCode === 554) {
    return new HttpError(413, "The mail server refused this message (size or content limits).");
  }
  if (err.responseCode && err.responseCode >= 450 && err.responseCode < 460) {
    return new HttpError(503, "The mail server is temporarily unavailable or you have hit a sending limit. Try again later.");
  }
  if (err.code && ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNREFUSED", "EDNS", "ENOTFOUND"].includes(err.code)) {
    return new HttpError(503, "Could not reach the outgoing mail server. Nothing was sent; you can retry.");
  }
  return new HttpError(502, "The mail server could not send this message.");
}

export async function POST(req: NextRequest) {
  const g = guard(req, true);
  if ("status" in g) return g;

  let claimedId: string | null = null;
  try {
    const form = await req.formData().catch(() => null);
    const raw = form?.get("payload");
    const parsed = typeof raw === "string" ? payload.safeParse(safeJson(raw)) : null;
    if (!form || !parsed?.success) throw new HttpError(400, "Invalid message.");
    const p = parsed.data;
    const { limits, smtp } = getConfig();

    // Recipients: at least one, no duplicates, within the plan limit.
    const seen = new Set<string>();
    const dedupe = (list: string[]) => list.filter((a) => !seen.has(a.toLowerCase()) && seen.add(a.toLowerCase()));
    const to = dedupe(p.to);
    const cc = dedupe(p.cc);
    const bcc = dedupe(p.bcc);
    const all = [...to, ...cc, ...bcc];
    if (!all.length) throw new HttpError(400, "Add at least one recipient.");
    if (all.length > limits.maxRecipients) {
      throw new HttpError(400, `A message can have at most ${limits.maxRecipients} recipients (To, Cc and Bcc together).`);
    }

    // Attachments from the form, validated.
    const attachments: OutAttachment[] = [];
    let total = 0;
    for (const f of form.getAll("attachments")) {
      if (typeof f === "string") continue;
      if (BLOCKED_EXT.test(f.name)) throw new HttpError(400, `"${cleanName(f.name)}" is a file type that cannot be sent.`);
      if (f.size > limits.maxAttachmentBytes) {
        throw new HttpError(413, `"${cleanName(f.name)}" is larger than ${mb(limits.maxAttachmentBytes)}.`);
      }
      total += f.size;
      attachments.push({
        filename: cleanName(f.name),
        content: Buffer.from(await f.arrayBuffer()),
        contentType: /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : "application/octet-stream",
      });
    }

    // Forwarding carries the original's files (server-side, so they are never re-uploaded).
    if (p.forwardOf) {
      const original = await loadMessage(g.sid, p.forwardOf.folder, p.forwardOf.uid);
      for (const info of listAttachments(original)) {
        const a = original.attachments[info.index];
        if (!a) continue;
        total += a.content.length;
        attachments.push({ filename: cleanName(info.filename), content: a.content, contentType: info.contentType });
      }
    }
    if (total > limits.maxTotalBytes) {
      throw new HttpError(413, `Attachments total ${mb(total)}; the limit is ${mb(limits.maxTotalBytes)} per message.`);
    }

    // Retry safety: one id per composed message.
    const claim = claimSend(g.email, p.clientId);
    if (claim.state === "done") return jsonResponse(claim.result);
    if (claim.state === "inflight") throw new HttpError(409, "This message is already being sent.");
    claimedId = p.clientId;

    if (!canSend(g.email)) {
      throw new HttpError(429, `Daily sending limit reached (${limits.dailySends} messages per 24 hours). Try again later.`);
    }

    const creds = getCredentials(g.sid);
    if (!creds) throw new SessionGone();

    const html = sanitizeOutgoingHtml(p.html);
    const text = htmlToText(html);
    const subject = p.subject.replace(/[\r\n]+/g, " ").trim();
    const domain = g.email.split("@")[1] ?? "localhost";
    const messageId = `<${randomUUID()}@${domain}>`;
    const date = new Date();

    const common = {
      from: g.email, // always the signed-in mailbox: never another user's address
      to,
      cc,
      subject,
      html,
      text,
      attachments,
      messageId,
      date,
      inReplyTo: p.inReplyTo,
      references: p.references.length ? p.references : undefined,
    };
    // Wire copy has no Bcc header (recipients are given via the SMTP envelope); the Sent copy keeps it.
    const wire = await new MailComposer(common).compile().build();
    const stored = bcc.length ? await new MailComposer({ ...common, bcc, keepBcc: true }).compile().build() : wire;

    const transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: creds.email, pass: creds.password },
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 60_000,
    });
    try {
      await transport.sendMail({ envelope: { from: g.email, to: all }, raw: wire });
    } catch (e) {
      throw smtpFailure(e);
    } finally {
      transport.close();
    }
    recordSend(g.email);

    // The server never files sent mail by itself: put a copy in Sent. A failure here must not
    // look like a failed send, because the message has already gone out.
    let savedToSent = false;
    try {
      await withMailbox(g.sid, async (client) => {
        const list = await listFolders(client);
        const sent = findSpecial(list, SPECIAL.sent);
        if (sent) {
          await client.append(sent.path, stored, ["\\Seen"], date);
          savedToSent = true;
        }
        if (p.replyTo) {
          const f = await resolveFolder(client, p.replyTo.folder);
          const lock = await client.getMailboxLock(f.path);
          try {
            await client.messageFlagsAdd([p.replyTo.uid], ["\\Answered"], { uid: true });
          } finally {
            lock.release();
          }
        }
      });
    } catch {
      savedToSent = false;
    }

    const result: SendResult = {
      ok: true,
      messageId,
      savedToSent,
      sendsUsed: sendsUsed(g.email),
      sendsLimit: limits.dailySends,
    };
    finishSend(g.email, p.clientId, result);
    claimedId = null;
    return jsonResponse(result);
  } catch (e) {
    // A failed attempt frees the id so the user's retry is a fresh attempt, not a duplicate.
    if (claimedId) releaseSend(g.email, claimedId);
    return errorResponse(e);
  }
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
