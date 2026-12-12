import type { ComposerInit } from "@/components/mail/Composer";
import type { MessageDetail } from "@/lib/mail/types";
import { addressLabel, escapeHtml, formatFullDate } from "./format";

const base = (s: string) => s.replace(/^((re|fwd?|fw):\s*)+/i, "").trim();

export function buildComposerInit(mode: "reply" | "replyAll" | "forward", d: MessageDetail, self: string): ComposerInit {
  const me = self.toLowerCase();
  const text = d.text.length > 20_000 ? `${d.text.slice(0, 20_000)}\n…` : d.text;
  const quoted = escapeHtml(text.trim()).replace(/\r?\n/g, "<br>");
  const when = formatFullDate(d.date);
  const from = d.from ? escapeHtml(addressLabel(d.from)) : "unknown sender";

  if (mode === "forward") {
    const header =
      `---------- Forwarded message ----------<br>From: ${from}<br>Date: ${escapeHtml(when)}<br>` +
      `Subject: ${escapeHtml(d.subject)}<br>To: ${escapeHtml(d.to.map(addressLabel).join(", "))}`;
    return {
      mode,
      to: [],
      cc: [],
      subject: `Fwd: ${base(d.subject)}`,
      html: `<p><br></p><div>${header}</div><p><br></p><div>${quoted}</div>`,
      references: [],
      forwardOf: { folder: d.folder, uid: d.uid },
      forwardAttachments: d.attachments.length,
    };
  }

  // Answer the sender, unless this is our own message: then continue with its recipient.
  const target = d.replyTo[0] ?? d.from;
  const primary = target && target.address.toLowerCase() !== me ? target.address : (d.to[0]?.address ?? target?.address ?? "");
  const to = primary ? [primary] : [];
  const cc =
    mode === "replyAll"
      ? [...d.to, ...d.cc]
          .map((a) => a.address)
          .filter((a, i, all) => a.toLowerCase() !== me && a.toLowerCase() !== primary.toLowerCase() && all.findIndex((x) => x.toLowerCase() === a.toLowerCase()) === i)
      : [];
  const refs = [...d.references, ...(d.messageId ? [d.messageId] : [])].slice(-20);

  return {
    mode,
    to,
    cc,
    subject: `Re: ${base(d.subject)}`,
    html: `<p><br></p><div>On ${escapeHtml(when)}, ${from} wrote:</div><blockquote>${quoted}</blockquote>`,
    inReplyTo: d.messageId ?? undefined,
    references: refs,
    replyTo: { folder: d.folder, uid: d.uid },
    forwardAttachments: 0,
  };
}
