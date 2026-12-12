import { randomBytes } from "node:crypto";
import { getConfig } from "./config";
import { MAX_SESSIONS_PER_MAILBOX } from "./constants";
import { open, seal, type Sealed } from "./crypto";

interface SessionRecord {
  id: string;
  email: string;
  password: Sealed;
  remember: boolean;
  createdAt: number;
  lastSeenAt: number;
  expiresAt: number;
}

export interface PublicSession {
  id: string;
  email: string;
  remember: boolean;
  createdAt: number;
  expiresAt: number;
}

// Held on globalThis so Next.js dev reloads and separately bundled routes share one store.
const g = globalThis as unknown as {
  __uksSessions?: Map<string, SessionRecord>;
  __uksSessionSweep?: NodeJS.Timeout;
};
const store = (): Map<string, SessionRecord> => (g.__uksSessions ??= new Map());

function isLive(s: SessionRecord, now: number): boolean {
  if (now >= s.expiresAt) return false;
  if (!s.remember && now - s.lastSeenAt > getConfig().session.idleMs) return false;
  return true;
}

export function sweepSessions(now = Date.now()): void {
  for (const [id, s] of store()) if (!isLive(s, now)) store().delete(id);
}

function ensureSweeper(): void {
  if (g.__uksSessionSweep) return;
  g.__uksSessionSweep = setInterval(() => sweepSessions(), 60_000);
  g.__uksSessionSweep.unref?.();
}

export function createSession(
  input: { email: string; password: string; remember: boolean },
  now = Date.now(),
): { id: string; maxAgeSec: number | null } {
  ensureSweeper();
  const cfg = getConfig().session;
  const email = input.email.toLowerCase();

  // Enforce the per-mailbox cap by evicting the oldest sessions.
  const mine = [...store().values()]
    .filter((s) => s.email === email && isLive(s, now))
    .sort((a, b) => a.createdAt - b.createdAt);
  while (mine.length >= MAX_SESSIONS_PER_MAILBOX) store().delete(mine.shift()!.id);

  const id = randomBytes(32).toString("base64url");
  const ttl = input.remember ? cfg.rememberTtlMs : cfg.ttlMs;
  store().set(id, {
    id,
    email,
    password: seal(input.password, id),
    remember: input.remember,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + ttl,
  });
  // "Remember" sessions get a persistent cookie; others a browser-session cookie.
  return { id, maxAgeSec: input.remember ? Math.floor(ttl / 1000) : null };
}

function lookup(id: string, now: number): SessionRecord | null {
  const s = store().get(id);
  if (!s) return null;
  if (!isLive(s, now)) {
    store().delete(id);
    return null;
  }
  s.lastSeenAt = now;
  return s;
}

export function getSession(id: string, now = Date.now()): PublicSession | null {
  const s = lookup(id, now);
  if (!s) return null;
  return { id: s.id, email: s.email, remember: s.remember, createdAt: s.createdAt, expiresAt: s.expiresAt };
}

/** Server-side only. Decrypts the mailbox password for an IMAP/SMTP operation. */
export function getCredentials(id: string, now = Date.now()): { email: string; password: string } | null {
  const s = lookup(id, now);
  if (!s) return null;
  try {
    return { email: s.email, password: open(s.password, s.id) };
  } catch {
    store().delete(id);
    return null;
  }
}

export function destroySession(id: string): void {
  store().delete(id);
}
