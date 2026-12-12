// IMAP custom-keyword compatibility test (for storing labels as IMAP keywords).
//
// WHAT IT TOUCHES: it creates two TEMPORARY folders named INBOX.UKS-KWTEST-<id>-A/-B, puts clearly marked
// test messages in them ("[UKS TEST - SAFE TO DELETE]"), tests keywords, then deletes ONLY those folders.
// It never opens, flags, moves or deletes any of your real messages or folders. Before deleting a folder it
// checks that every message in it carries our X-UKS-Test header; if anything else is in there it refuses
// to delete and tells you.
//
// Usage:  node --env-file=.env scripts/test-keywords.mjs you@ukservices.co.in [--keep]
//   --keep  pauses before cleanup so you can look at the test message in Hostinger webmail / a phone client.
import { ImapFlow } from "imapflow";
import crypto from "node:crypto";
import readline from "node:readline";

const user = process.argv[2];
const keep = process.argv.includes("--keep");
if (!user) { console.error("Usage: node scripts/test-keywords.mjs <mailbox> [--keep]"); process.exit(1); }
const HOST = process.env.IMAP_HOST ?? "imap.hostinger.com";
const PORT = Number(process.env.IMAP_PORT ?? 993);

function ask(prompt, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { if (s.includes(prompt)) rl.output.write(s); };
    rl.question(prompt, (a) => { if (hidden) rl.output.write("\n"); rl.close(); resolve(a); });
  });
}

const pass = process.env.MAILBOX_PASSWORD || (await ask("Mailbox password: ", true));
const mk = () => { const c = new ImapFlow({ host: HOST, port: PORT, secure: true, auth: { user, pass }, logger: false }); c.on("error", () => {}); return c; };

const id = crypto.randomBytes(4).toString("hex");
const results = [];
const note = (name, status, detail = "") => { results.push({ name, status, detail }); console.log(`  [${status}] ${name}${detail ? " - " + detail : ""}`); };
const errText = (e) => (e?.responseText || e?.message || String(e)).toString().slice(0, 160);
const flagsOf = async (c, path, uid) => {
  const lock = await c.getMailboxLock(path);
  try { const m = await c.fetchOne(String(uid), { flags: true, uid: true }, { uid: true }); return m ? [...m.flags] : null; }
  finally { lock.release(); }
};
const has = (flags, k) => !!flags && flags.some((f) => f.toLowerCase() === k.toLowerCase());

const created = [];
let c = mk();
try {
  await c.connect();
  const list = await c.list();
  const delim = list.find((x) => x.path === "INBOX")?.delimiter ?? ".";
  const A = `INBOX${delim}UKS-KWTEST-${id}-A`;
  const B = `INBOX${delim}UKS-KWTEST-${id}-B`;
  console.log(`\nTest id ${id}. Temporary folders: ${A} and ${B}\n`);

  // 1. temp folders + marked test message
  for (const p of [A, B]) {
    try { await c.mailboxCreate(p); created.push(p); note(`create temp folder ${p.split(delim).pop()}`, "PASS"); }
    catch (e) { note(`create temp folder ${p}`, "FAIL", errText(e)); throw new Error("cannot create temp folder; aborting without touching anything"); }
  }
  const raw =
    `From: <${user}>\r\nTo: <${user}>\r\nSubject: [UKS TEST - SAFE TO DELETE] keyword test ${id}\r\n` +
    `Date: ${new Date().toUTCString()}\r\nMessage-ID: <uks-kwtest-${id}@ukservices.co.in>\r\nX-UKS-Test: ${id}\r\n` +
    `MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n` +
    `Created by the UK SERVICES webmail keyword test. It is deleted automatically.\r\n`;
  const ap = await c.append(A, Buffer.from(raw), ["\\Seen"]);
  const uid = ap.uid;
  note("append marked test message", uid ? "PASS" : "FAIL", `uid ${uid}`);

  let lock = await c.getMailboxLock(A);
  const perm = c.mailbox.permanentFlags ? [...c.mailbox.permanentFlags] : [];
  const mod0 = c.mailbox.highestModseq;
  lock.release();
  note("PERMANENTFLAGS allows custom keywords (\\*)", perm.includes("\\*") ? "PASS" : "FAIL", perm.join(" "));

  const add = async (k) => { const l = await c.getMailboxLock(A); try { await c.messageFlagsAdd(String(uid), [k], { uid: true }); } finally { l.release(); } };
  const del = async (k) => { const l = await c.getMailboxLock(A); try { await c.messageFlagsRemove(String(uid), [k], { uid: true }); } finally { l.release(); } };

  // 2. basic store + fetch
  const K1 = "uks-lb-a1b2c3d4";
  try { await add(K1); const f = await flagsOf(c, A, uid); note("STORE +FLAGS custom keyword, FETCH returns it", has(f, K1) ? "PASS" : "FAIL", f?.join(" ")); }
  catch (e) { note("STORE custom keyword", "FAIL", errText(e)); }
  const f1 = await flagsOf(c, A, uid);
  note("keyword case preserved as written", f1?.includes(K1) ? "PASS" : "INFO", f1?.filter((x) => x.toLowerCase() === K1).join(""));

  // 3. name rules
  for (const [label, name] of [["underscore", "uks_under"], ["dot", "uks.dot"], ["dash", "uks-dash"], ["dollar prefix", "$uks-dollar"], ["upper case", "UKS-UPPER"], ["unicode", "uks-ünï"], ["space", "bad name"]]) {
    try { await add(name); const f = await flagsOf(c, A, uid); note(`keyword name: ${label}`, has(f, name) ? "PASS" : "INFO", has(f, name) ? "accepted" : "accepted but not returned as written"); }
    catch (e) { note(`keyword name: ${label}`, "INFO", "rejected: " + errText(e)); }
  }
  const lens = {};
  for (const n of [20, 50, 51, 64, 100]) {
    const name = "uks-" + "x".repeat(n - 4);
    try { await add(name); const f = await flagsOf(c, A, uid); lens[n] = has(f, name) ? "ok" : "not stored"; }
    catch (e) { lens[n] = "rejected"; }
  }
  note("keyword length limits", "INFO", Object.entries(lens).map(([n, v]) => `${n}:${v}`).join("  "));

  // 4. many keywords on one message
  let accepted = 0;
  for (let i = 0; i < 40; i++) { try { await add(`uks-many-${String(i).padStart(2, "0")}`); accepted++; } catch { break; } }
  const fm = await flagsOf(c, A, uid);
  note("many keywords on one message", "INFO", `${accepted}/40 accepted, ${fm?.filter((x) => x.startsWith("uks-many-")).length} returned`);

  // 5. search by keyword
  lock = await c.getMailboxLock(A);
  try {
    const hit = await c.search({ keyword: K1 }, { uid: true });
    const miss = await c.search({ keyword: "uks-never-set" }, { uid: true });
    const unk = await c.search({ unKeyword: K1 }, { uid: true });
    note("SEARCH KEYWORD finds the message", hit && hit.includes(uid) ? "PASS" : "FAIL", JSON.stringify(hit));
    note("SEARCH KEYWORD for unused keyword is empty", !miss || miss.length === 0 ? "PASS" : "FAIL");
    note("SEARCH UNKEYWORD excludes the message", !unk || !unk.includes(uid) ? "PASS" : "FAIL");
  } catch (e) { note("SEARCH KEYWORD", "FAIL", errText(e)); } finally { lock.release(); }

  // 6. CONDSTORE change detection
  try {
    lock = await c.getMailboxLock(A);
    const changed = [];
    for await (const m of c.fetch("1:*", { uid: true, flags: true }, { changedSince: mod0, uid: true })) changed.push(m.uid);
    note("CONDSTORE: change since earlier modseq is reported", changed.includes(uid) ? "PASS" : "FAIL", `modseq ${mod0} -> ${c.mailbox.highestModseq}`);
    lock.release();
  } catch (e) { note("CONDSTORE changedSince", "FAIL", errText(e)); try { lock.release(); } catch {} }

  // 7. persistence across logout/reconnect, and visibility from a second connection
  await c.logout();
  c = mk(); await c.connect();
  const f2 = await flagsOf(c, A, uid);
  note("keywords persist after logout and reconnect", has(f2, K1) ? "PASS" : "FAIL", f2?.filter((x) => x.startsWith("uks-lb")).join(" "));
  const c2 = mk(); await c2.connect();
  const f3 = await flagsOf(c2, A, uid);
  note("second simultaneous connection sees the keyword", has(f3, K1) ? "PASS" : "FAIL");
  await c2.logout();

  // 8. COPY and MOVE keep keywords
  lock = await c.getMailboxLock(A);
  let copyUid = null;
  try { const r = await c.messageCopy(String(uid), B, { uid: true }); copyUid = r?.uidMap?.get(uid); } catch (e) { note("COPY to another folder", "FAIL", errText(e)); } finally { lock.release(); }
  if (copyUid) {
    const fc = await flagsOf(c, B, copyUid);
    note("COPY keeps keywords", has(fc, K1) ? "PASS" : "FAIL", fc?.filter((x) => x.startsWith("uks-lb")).join(" "));
    lock = await c.getMailboxLock(B);
    let movedUid = null;
    try { const r = await c.messageMove(String(copyUid), A, { uid: true }); movedUid = r?.uidMap?.get(copyUid); } catch (e) { note("MOVE to another folder", "FAIL", errText(e)); } finally { lock.release(); }
    if (movedUid) { const fmv = await flagsOf(c, A, movedUid); note("MOVE keeps keywords", has(fmv, K1) ? "PASS" : "FAIL"); }
  }

  // 9. removal is safe
  const before = await flagsOf(c, A, uid);
  await del(K1);
  const after = await flagsOf(c, A, uid);
  note("keyword removal works", !has(after, K1) ? "PASS" : "FAIL");
  note("removal leaves other flags and the message intact", after && after.includes("\\Seen") && !after.includes("\\Deleted") && has(after, "uks-dash") ? "PASS" : "FAIL", `before ${before?.length} flags, after ${after?.length}`);

  // 10. optional manual client check
  if (keep) {
    await add(K1); await add("uks-important");
    console.log(`\n--keep: open folder "${A.split(delim).pop()}" in Hostinger webmail (and a phone/desktop mail app if you can).`);
    console.log(`Look at "[UKS TEST - SAFE TO DELETE] keyword test ${id}". Does it open normally? Does any client show tags/labels such as ${K1}?`);
    await ask("Press Enter when done to clean up the test folders... ");
  }
} catch (e) {
  note("test run", "FAIL", errText(e));
} finally {
  // Cleanup: only folders THIS run created, and only if every message in them is ours.
  console.log("\nCleanup");
  try { await c.logout(); } catch { try { c.close(); } catch {} }
  const cc = mk();
  try {
    await cc.connect();
    for (const p of created) {
      let ours = true, count = 0;
      const l = await cc.getMailboxLock(p);
      try {
        for await (const m of cc.fetch("1:*", { uid: true, headers: ["x-uks-test"] })) {
          count++;
          if (!m.headers || !m.headers.toString().includes(id)) ours = false;
        }
      } finally { l.release(); }
      if (ours) { await cc.mailboxDelete(p); console.log(`  deleted ${p} (${count} test message${count === 1 ? "" : "s"})`); }
      else console.log(`  NOT deleted: ${p} contains a message that is not ours. Please check and remove it manually.`);
    }
    await cc.logout();
  } catch (e) { console.log("  cleanup problem:", errText(e), "\n  Remaining test folders, if any:", created.join(", ")); }
}

const fails = results.filter((r) => r.status === "FAIL").length;
console.log(`\nSummary: ${results.filter((r) => r.status === "PASS").length} passed, ${fails} failed, ${results.filter((r) => r.status === "INFO").length} informational.`);
console.log(fails === 0 ? "Verdict: IMAP keywords look usable for labels." : "Verdict: do NOT rely on IMAP keywords for labels until the FAIL lines are explained.");
