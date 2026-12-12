import type { FetchMessageObject, MessageStructureObject } from "imapflow";
import type { MessageSummary } from "./types";

export const SUMMARY_QUERY = { uid: true, flags: true, envelope: true, bodyStructure: true, size: true } as const;

function hasAttachment(node: MessageStructureObject | undefined): boolean {
  if (!node) return false;
  const type = (node.type ?? "").toLowerCase();
  if (node.disposition?.toLowerCase() === "attachment") return true;
  if (node.childNodes?.length) return node.childNodes.some(hasAttachment);
  // A leaf that is neither text nor an embedded (related) image is a file.
  const named = !!(node.dispositionParameters?.filename || node.parameters?.name);
  return named && !type.startsWith("text/") && !(type.startsWith("image/") && !!node.id);
}

export function toSummary(m: FetchMessageObject): MessageSummary {
  const env = m.envelope;
  const addr = (a?: { name?: string; address?: string }) =>
    a?.address ? { name: a.name ?? "", address: a.address } : null;
  const from = addr(env?.from?.[0]);
  return {
    uid: m.uid,
    from,
    to: (env?.to ?? []).map(addr).filter((x): x is { name: string; address: string } => x !== null),
    subject: env?.subject ?? "",
    date: env?.date ? new Date(env.date).toISOString() : m.internalDate ? new Date(m.internalDate).toISOString() : null,
    seen: m.flags?.has("\\Seen") ?? false,
    flagged: m.flags?.has("\\Flagged") ?? false,
    answered: m.flags?.has("\\Answered") ?? false,
    hasAttachment: hasAttachment(m.bodyStructure),
    size: m.size ?? 0,
  };
}
