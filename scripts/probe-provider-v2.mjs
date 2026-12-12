// Follow-up to probe-provider.mjs. Fixes two weaknesses in the first run:
//  (1) ManageSieve: the first script printed "not reachable" and then a late "OPEN" line because of
//      a race between its handlers. This one settles each attempt exactly once and also tries TLS-first.
//  (2) PERMANENTFLAGS: the first script used a read-only (EXAMINE) open, which always reports none.
//      This one uses a normal SELECT, which is the only way to learn whether custom keywords are allowed.
// Read-only. Nothing is sent, moved, flagged or deleted.
// Usage:  node --env-file=.env scripts/probe-provider-v2.mjs you@ukservices.co.in
import net from "node:net";
import tls from "node:tls";
import readline from "node:readline";
import { ImapFlow } from "imapflow";

const user = process.argv[2];
if (!user) { console.error("Usage: node scripts/probe-provider-v2.mjs <mailbox>"); process.exit(1); }
const HOST = process.env.IMAP_HOST ?? "imap.hostinger.com";

function askHidden(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(prompt)) rl.output.write(s); };
    rl.question(prompt, (a) => { rl.output.write("\n"); rl.close(); resolve(a); });
  });
}

function attempt(label, connect, port) {
  return new Promise((resolve) => {
    let settled = false, data = "", socket;
    const done = (msg) => { if (settled) return; settled = true; clearTimeout(timer); socket?.destroy(); console.log(`    ${label}: ${msg}`); resolve(); };
    const timer = setTimeout(() => done(data ? `partial data: ${JSON.stringify(data.slice(0, 200))}` : "no data within 8s"), 8000);
    const evt = label.includes("TLS") ? "secureConnect" : "connect";
    socket = connect();
    socket.on(evt, () => { console.log(`    ${label}: TCP connected on ${port}, waiting for greeting...`); });
    socket.on("data", (d) => {
      data += d.toString("utf8");
      if (/^OK/m.test(data) || /\r?\nOK/.test(data)) done("GREETING RECEIVED:\n      " + data.trim().replace(/\r?\n/g, "\n      ").slice(0, 600));
    });
    socket.on("error", (e) => done(`error ${e.code ?? e.message}${data ? " after data " + JSON.stringify(data.slice(0, 120)) : " (no data received)"}`));
    socket.on("close", () => done(data ? `closed after: ${JSON.stringify(data.slice(0, 200))}` : "closed by server without sending a greeting"));
  });
}

console.log(`[1] ManageSieve on ${HOST}`);
for (const port of [4190, 2000]) {
  await attempt(`plain  :${port}`, () => net.connect({ host: HOST, port }), port);
  await attempt(`TLS-first :${port}`, () => tls.connect({ host: HOST, port, servername: HOST }), port);
}

const pass = process.env.MAILBOX_PASSWORD || (await askHidden("\nMailbox password: "));
console.log(`\n[2] IMAP SELECT (not read-only) on ${HOST}`);
const c = new ImapFlow({ host: HOST, port: 993, secure: true, auth: { user, pass }, logger: false });
c.on("error", () => {});
try {
  await c.connect();
  const lock = await c.getMailboxLock("INBOX"); // SELECT, not EXAMINE
  try {
    const pf = c.mailbox.permanentFlags ? [...c.mailbox.permanentFlags] : [];
    console.log("    PERMANENTFLAGS:", pf.join(" ") || "(none reported)");
    console.log("    custom keywords allowed (\\*):", pf.includes("\\*") ? "YES" : "NO");
    console.log("    UIDVALIDITY:", String(c.mailbox.uidValidity), " UIDNEXT:", String(c.mailbox.uidNext));
  } finally { lock.release(); }
  await c.logout();
} catch (e) {
  console.log("    failed:", e.responseText || e.message);
}
console.log("\nDone. Nothing was changed.");
