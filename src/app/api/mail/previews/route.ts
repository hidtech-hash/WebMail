import type { MessageStructureObject } from "imapflow";
import type { NextRequest } from "next/server";
import { errorResponse, guard, HttpError, jsonResponse } from "@/lib/mail/errors";
import { resolveFolder } from "@/lib/mail/folders";
import { htmlToText } from "@/lib/mail/html";
import { withMailbox } from "@/lib/mail/pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TextPart = { part: string; html: boolean };

function findTextPart(root: MessageStructureObject): TextPart | null {
  let htmlFallback: TextPart | null = null;
  const walk = (n: MessageStructureObject, isRoot: boolean): TextPart | null => {
    if (n.childNodes?.length) {
      for (const c of n.childNodes) {
        const r = walk(c, false);
        if (r) return r;
      }
      return null;
    }
    if (n.disposition?.toLowerCase() === "attachment") return null;
    const type = (n.type ?? "").toLowerCase();
    const part = n.part ?? (isRoot ? "1" : undefined);
    if (!part) return null;
    if (type === "text/plain") return { part, html: false };
    if (type === "text/html" && !htmlFallback) htmlFallback = { part, html: true };
    return null;
  };
  return walk(root, true) ?? htmlFallback;
}

async function readLimited(stream: AsyncIterable<Buffer | string>, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of stream) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(c);
    chunks.push(b);
    n += b.length;
    if (n >= max) break;
  }
  return Buffer.concat(chunks).subarray(0, max);
}

function decode(buf: Buffer, charset?: string): string {
  try {
    return new TextDecoder(charset || "utf-8").decode(buf);
  } catch {
    return buf.toString("utf8");
  }
}

/** Preview snippets load after the list renders, so a slow server never blocks the inbox. */
export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if ("status" in g) return g;
  try {
    const sp = req.nextUrl.searchParams;
    const uids = (sp.get("uids") ?? "")
      .split(",")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0)
      .slice(0, 25);
    if (!uids.length) throw new HttpError(400, "Invalid uids.");

    const previews = await withMailbox(g.sid, async (client) => {
      const folder = await resolveFolder(client, sp.get("folder"));
      const lock = await client.getMailboxLock(folder.path, { readOnly: true });
      try {
        const parts = new Map<number, TextPart>();
        for await (const m of client.fetch(uids, { uid: true, bodyStructure: true }, { uid: true })) {
          const p = m.bodyStructure ? findTextPart(m.bodyStructure) : null;
          if (p) parts.set(m.uid, p);
        }
        const out: Record<number, string> = {};
        for (const uid of uids) {
          if (req.signal.aborted) break; // the reader moved on: free the connection for what they asked next
          const p = parts.get(uid);
          if (!p) continue;
          try {
            const dl = await client.download(String(uid), p.part, { uid: true, maxBytes: 6144 });
            if (!dl?.content) continue;
            const raw = decode(await readLimited(dl.content, 6144), dl.meta?.charset);
            const text = (p.html ? htmlToText(raw) : raw).replace(/\s+/g, " ").trim();
            out[uid] = text.slice(0, 140);
          } catch {
            /* a missing preview is not an error */
          }
        }
        return out;
      } finally {
        lock.release();
      }
    });
    return jsonResponse({ previews });
  } catch (e) {
    return errorResponse(e);
  }
}
