import { describe, expect, it } from "vitest";
import { buildComposerInit } from "@/lib/client/compose";
import type { MessageDetail } from "@/lib/mail/types";

const base: MessageDetail = {
  uid: 7,
  folder: "INBOX",
  subject: "Quarterly numbers",
  from: { name: "Asha", address: "asha@client.com" },
  to: [{ name: "", address: "me@ukservices.co.in" }, { name: "", address: "Team@ukservices.co.in" }],
  cc: [{ name: "", address: "boss@client.com" }, { name: "", address: "team@ukservices.co.in" }],
  replyTo: [],
  date: "2026-11-30T10:00:00.000Z",
  messageId: "<m2@client.com>",
  inReplyTo: "<m1@client.com>",
  references: ["<m0@client.com>", "<m1@client.com>"],
  text: "Hello\nsecond line <b>not html</b>",
  attachments: [{ index: 0, filename: "q3.xlsx", contentType: "application/octet-stream", size: 10 }],
  remoteImages: 0,
};

describe("reply / forward", () => {
  it("replies to the sender with a single Re: prefix and threading headers", () => {
    const r = buildComposerInit("reply", { ...base, subject: "Re: Quarterly numbers" }, "me@ukservices.co.in");
    expect(r.to).toEqual(["asha@client.com"]);
    expect(r.cc).toEqual([]);
    expect(r.subject).toBe("Re: Quarterly numbers");
    expect(r.inReplyTo).toBe("<m2@client.com>");
    expect(r.references).toEqual(["<m0@client.com>", "<m1@client.com>", "<m2@client.com>"]);
    expect(r.replyTo).toEqual({ folder: "INBOX", uid: 7 });
  });

  it("reply-all drops me and duplicates (case-insensitive) and the primary recipient", () => {
    const r = buildComposerInit("replyAll", base, "ME@ukservices.co.in");
    expect(r.to).toEqual(["asha@client.com"]);
    expect(r.cc).toEqual(["Team@ukservices.co.in", "boss@client.com"]);
  });

  it("replying to my own message continues with its recipient", () => {
    const mine = { ...base, from: { name: "", address: "me@ukservices.co.in" } };
    expect(buildComposerInit("reply", mine, "me@ukservices.co.in").to).toEqual(["me@ukservices.co.in"]);
  });

  it("forward has no recipients, carries the original by reference, and escapes the body", () => {
    const f = buildComposerInit("forward", base, "me@ukservices.co.in");
    expect(f.to).toEqual([]);
    expect(f.subject).toBe("Fwd: Quarterly numbers");
    expect(f.forwardOf).toEqual({ folder: "INBOX", uid: 7 });
    expect(f.forwardAttachments).toBe(1);
    expect(f.html).not.toContain("<b>not html</b>");
    expect(f.html).toContain("&lt;b&gt;not html&lt;/b&gt;");
  });
});
