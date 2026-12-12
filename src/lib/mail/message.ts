import type { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import { HttpError } from "./errors";
import { resolveFolder } from "./folders";
import { INLINE_IMAGE_TYPES } from "./html";
import { withMailbox } from "./pool";
import type { Address, AttachmentInfo, MessageDetail } from "./types";

/** Short-lived parsed-message cache: the page asks for metadata and the body back to back. */
interface CacheEntry {
  parsed: ParsedMail;
  at: number;
}
const TTL = 60_000;
const MAX_ENTRIES = 8;
const MAX_CACHED_BYTES = 12 * 1024 * 1024;
const g = globalThis as unknown as { __uksMsgCache?: Map<string, CacheEntry> };
const cache = (): Map<string, CacheEntry> => (g.__uksMsgCache ??= new Map());

function cacheGet(key: string): ParsedMail | null {
  const e = cache().get(key);
  if (!e) return null;
  if (Date.now() - e.at > TTL) {
    cache().delete(key);
    return null;
  }
  return e.parsed;
}

function cachePut(key: string, parsed: ParsedMail, bytes: number): void {
  if (bytes > MAX_CACHED_BYTES) return;
  const c = cache();
  for (const [k, v] of c) if (Date.now() - v.at > TTL) c.delete(k);
  while (c.size >= MAX_ENTRIES) c.delete(c.keys().next().value as string);
  c.set(key, { parsed, at: Date.now() });
}

export function dropFromCache(sid: string, folder: string, uids: number[]): void {
  for (const uid of uids) cache().delete(`${sid}|${folder}|${uid}`);
}

export async function loadMessage(sid: string, folderPath: string, uid: number): Promise<ParsedMail> {
  const key = `${sid}|${folderPath}|${uid}`;
  const hit = cacheGet(key);
  if (hit) return hit;

  const { parsed, bytes } = await withMailbox(sid, async (client: ImapFlow) => {
    const folder = await resolveFolder(client, folderPath);
    const lock = await client.getMailboxLock(folder.path, { readOnly: true });
    try {
      const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!msg || !msg.source) throw new HttpError(404, "Message not found. It may have been moved or deleted.");
      return { parsed: await simpleParser(msg.source), bytes: msg.source.length };
    } finally {
      lock.release();
    }
  });
  cachePut(key, parsed, bytes);
  return parsed;
}

function flatten(a: AddressObject | AddressObject[] | undefined): Address[] {
  if (!a) return [];
  const list = Array.isArray(a) ? a : [a];
  return list
    .flatMap((o) => o.value)
    .filter((v) => !!v.address)
    .map((v) => ({ name: v.name ?? "", address: v.address as string }));
}

const stripBrackets = (s: string) => s.replace(/^<|>$/g, "");

/** Embedded images (cid:) as data URIs; capped so a hostile message cannot balloon the response. */
export function buildCidMap(parsed: ParsedMail): Map<string, string> {
  const map = new Map<string, string>();
  let total = 0;
  for (const a of parsed.attachments) {
    if (!a.contentId || !INLINE_IMAGE_TYPES.has(a.contentType.toLowerCase())) continue;
    if (a.size > 2 * 1024 * 1024 || total + a.size > 8 * 1024 * 1024) continue;
    total += a.size;
    map.set(stripBrackets(a.contentId), `data:${a.contentType.toLowerCase()};base64,${a.content.toString("base64")}`);
  }
  return map;
}

export function listAttachments(parsed: ParsedMail): AttachmentInfo[] {
  const cid = buildCidMap(parsed);
  const out: AttachmentInfo[] = [];
  parsed.attachments.forEach((a, index) => {
    const embedded = !!a.contentId && cid.has(stripBrackets(a.contentId)) && a.related === true;
    if (embedded) return;
    out.push({
      index,
      filename: a.filename || `attachment-${index + 1}`,
      contentType: a.contentType || "application/octet-stream",
      size: a.size,
    });
  });
  return out;
}

export function toDetail(parsed: ParsedMail, folder: string, uid: number, remoteImages: number): MessageDetail {
  const refs = parsed.references;
  return {
    uid,
    folder,
    subject: parsed.subject ?? "",
    from: flatten(parsed.from)[0] ?? null,
    to: flatten(parsed.to),
    cc: flatten(parsed.cc),
    replyTo: flatten(parsed.replyTo),
    date: parsed.date ? parsed.date.toISOString() : null,
    messageId: parsed.messageId ?? null,
    inReplyTo: parsed.inReplyTo ?? null,
    references: Array.isArray(refs) ? refs : refs ? [refs] : [],
    text: (parsed.text ?? "").slice(0, 200_000),
    attachments: listAttachments(parsed),
    remoteImages,
  };
}
