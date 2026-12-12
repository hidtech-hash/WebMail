// Phase 1 connectivity check against ONE real mailbox.
// Usage:
//   npm i imapflow nodemailer
//   node --env-file=.env test-connection.mjs you@ukservices.co.in
//   node --env-file=.env test-connection.mjs you@ukservices.co.in --send-to other@example.com
// The password is typed at a hidden prompt (or read from MAILBOX_PASSWORD).
// It is never printed or written anywhere.
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";
import readline from "node:readline";

const user = process.argv[2];
const sendTo = process.argv.includes("--send-to")
  ? process.argv[process.argv.indexOf("--send-to") + 1]
  : null;
if (!user) {
  console.error("Usage: node test-connection.mjs <mailbox> [--send-to <address>]");
  process.exit(1);
}

const env = (k, d) => process.env[k] ?? d;
const bool = (v) => String(v).toLowerCase() === "true";

function askHidden(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(prompt)) rl.output.write(s); };
    rl.question(prompt, (a) => { rl.output.write("\n"); rl.close(); resolve(a); });
  });
}

const pass = process.env.MAILBOX_PASSWORD || (await askHidden("Mailbox password: "));

// ---- IMAP ----
console.log("\n[IMAP] connecting...");
const imap = new ImapFlow({
  host: env("IMAP_HOST", "imap.hostinger.com"),
  port: Number(env("IMAP_PORT", 993)),
  secure: bool(env("IMAP_SECURE", "true")),
  auth: { user, pass },
  logger: false,
});
try {
  await imap.connect();
  console.log("[IMAP] login OK");
  console.log("[IMAP] capabilities:", [...imap.capabilities.keys()].join(" "));
  const boxes = await imap.list();
  console.log("[IMAP] folders:");
  for (const b of boxes) console.log(`  ${b.path}${b.specialUse ? "  (" + b.specialUse + ")" : ""}`);
  const lock = await imap.getMailboxLock("INBOX");
  try {
    console.log(`[IMAP] INBOX messages: ${imap.mailbox.exists}`);
  } finally { lock.release(); }
  try {
    const q = await imap.getQuota("INBOX");
    console.log("[IMAP] quota:", q ? JSON.stringify(q.storage ?? q) : "not reported");
  } catch { console.log("[IMAP] quota: not supported"); }
  await imap.logout();
} catch (e) {
  console.error("[IMAP] FAILED:", e.responseText || e.message);
  process.exitCode = 1;
}

// ---- SMTP ----
console.log("\n[SMTP] connecting...");
const smtp = nodemailer.createTransport({
  host: env("SMTP_HOST", "smtp.hostinger.com"),
  port: Number(env("SMTP_PORT", 465)),
  secure: bool(env("SMTP_SECURE", "true")),
  auth: { user, pass },
});
try {
  await smtp.verify();
  console.log("[SMTP] login OK");
  if (sendTo) {
    const info = await smtp.sendMail({
      from: user, to: sendTo,
      subject: "UK SERVICES webmail connectivity test",
      text: "Test message from the Phase 1 connectivity script.",
    });
    console.log("[SMTP] test mail accepted:", info.messageId);
    console.log("      (counts toward the 100/day send limit; not saved to Sent)");
  }
} catch (e) {
  console.error("[SMTP] FAILED:", e.response || e.message);
  process.exitCode = 1;
}
