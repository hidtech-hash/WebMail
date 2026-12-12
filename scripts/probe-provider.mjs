// Read-only probe of what Hostinger actually supports, so the expansion is built on facts.
// Usage:  node --env-file=.env scripts/probe-provider.mjs you@ukservices.co.in
// Password: hidden prompt (or MAILBOX_PASSWORD). Nothing is sent, moved or deleted.
// It briefly opens a few extra IMAP connections to find the concurrent-connection limit,
// then closes them all.
import net from "node:net";
import tls from "node:tls";
import readline from "node:readline";
import { ImapFlow } from "imapflow";

const user = process.argv[2];
if (!user) { console.error("Usage: node scripts/probe-provider.mjs <mailbox>"); process.exit(1); }
const IMAP_HOST = process.env.IMAP_HOST ?? "imap.hostinger.com";
const SMTP_HOST = process.env.SMTP_HOST ?? "smtp.hostinger.com";

function askHidden(prompt) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(prompt)) rl.output.write(s); };
    rl.question(prompt, (a) => { rl.output.write("\n"); rl.close(); resolve(a); });
  });
}

function readUntil(socket, done, ms = 6000) {
  return new Promise((resolve) => {
    let buf = "";
    const t = setTimeout(() => finish(), ms);
    const finish = () => { clearTimeout(t); socket.off("data", onData); resolve(buf); };
    const onData = (d) => { buf += d.toString("utf8"); if (done(buf)) finish(); };
    socket.on("data", onData);
  });
}

// 1) ManageSieve (server-side filters / vacation) on port 4190
async function probeSieve() {
  console.log("\n[1] ManageSieve (port 4190) on", IMAP_HOST);
  await new Promise((resolve) => {
    const s = net.connect({ host: IMAP_HOST, port: 4190, timeout: 6000 });
    s.on("connect", async () => {
      const banner = await readUntil(s, (b) => /\r?\nOK/.test(b) || /^OK/m.test(b));
      console.log("    OPEN. Greeting:", banner.replace(/\r?\n/g, " | ").slice(0, 300));
      s.destroy(); resolve();
    });
    s.on("timeout", () => { console.log("    no response (closed or filtered)"); s.destroy(); resolve(); });
    s.on("error", (e) => { console.log("    not reachable:", e.code ?? e.message); resolve(); });
  });
}

// 2) SMTP EHLO extensions (is DSN / SIZE offered?), no login needed
async function probeSmtp() {
  console.log("\n[2] SMTP EHLO on", SMTP_HOST + ":465");
  await new Promise((resolve) => {
    const s = tls.connect({ host: SMTP_HOST, port: 465, servername: SMTP_HOST, timeout: 8000 });
    s.on("secureConnect", async () => {
      await readUntil(s, (b) => /^220 /m.test(b));
      s.write("EHLO probe.local\r\n");
      const r = await readUntil(s, (b) => /^250 /m.test(b));
      const ext = r.split(/\r?\n/).filter(Boolean).map((l) => l.slice(4));
      console.log("    extensions:", ext.join(", "));
      console.log("    DSN extension offered:", ext.some((e) => /^DSN/i.test(e)) ? "YES" : "no");
      s.write("QUIT\r\n"); s.destroy(); resolve();
    });
    s.on("timeout", () => { console.log("    timed out"); s.destroy(); resolve(); });
    s.on("error", (e) => { console.log("    failed:", e.code ?? e.message); resolve(); });
  });
}

// 3) IMAP: custom keywords (labels), and how many connections are allowed at once
async function probeImap(pass) {
  const mk = () => new ImapFlow({
    host: IMAP_HOST, port: Number(process.env.IMAP_PORT ?? 993), secure: true,
    auth: { user, pass }, logger: false, connectionTimeout: 10000, greetingTimeout: 8000,
  });
  const first = mk();
  first.on("error", () => {});
  console.log("\n[3] IMAP on", IMAP_HOST);
  try { await first.connect(); } catch (e) { console.log("    login failed:", e.responseText || e.message); return; }
  const lock = await first.getMailboxLock("INBOX", { readOnly: true });
  try {
    const pf = first.mailbox.permanentFlags ? [...first.mailbox.permanentFlags] : [];
    console.log("    PERMANENTFLAGS:", pf.join(" ") || "(none reported)");
    console.log("    custom keywords (\\*) allowed:", pf.includes("\\*") ? "YES (labels can be stored as IMAP keywords)" : "NO (store labels in our database)");
  } finally { lock.release(); }

  const open = [first];
  const MAX = 12;
  let refused = null;
  for (let i = 2; i <= MAX; i++) {
    const c = mk(); c.on("error", () => {});
    try { await c.connect(); open.push(c); }
    catch (e) { refused = { n: i, msg: e.responseText || e.message }; break; }
  }
  console.log(refused
    ? `    concurrent IMAP connections: ${open.length} worked, #${refused.n} was refused (${refused.msg})`
    : `    concurrent IMAP connections: all ${MAX} tested connections worked (limit, if any, is higher)`);
  await Promise.all(open.map((c) => c.logout().catch(() => c.close())));
}

const pass = process.env.MAILBOX_PASSWORD || (await askHidden("Mailbox password: "));
await probeSieve();
await probeSmtp();
await probeImap(pass);
console.log("\nDone. Nothing was sent, moved or deleted.");
