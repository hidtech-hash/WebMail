import type { ImapFlow } from "imapflow";
import { getCredentials } from "../session";
import { SessionGone } from "./errors";
import { closeImap, openImap } from "./imap";

/**
 * One IMAP connection per signed-in session (so at most 5 per mailbox), opened on first use,
 * reused for every request, and closed after IDLE_MS without use or on sign-out.
 * Commands on a connection run one at a time; that keeps mailbox locks simple and means
 * a burst of page requests never opens extra connections to Hostinger.
 */
const IDLE_MS = 90_000;

interface Entry {
  client: ImapFlow | null;
  chain: Promise<unknown>;
  timer?: NodeJS.Timeout;
}

const g = globalThis as unknown as { __uksPool?: Map<string, Entry> };
const pool = (): Map<string, Entry> => (g.__uksPool ??= new Map());

export async function closeConnection(sid: string): Promise<void> {
  const e = pool().get(sid);
  if (!e) return;
  pool().delete(sid);
  clearTimeout(e.timer);
  const c = e.client;
  e.client = null;
  if (c) await closeImap(c);
}

export function withMailbox<T>(sid: string, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  let entry = pool().get(sid);
  if (!entry) {
    entry = { client: null, chain: Promise.resolve() };
    pool().set(sid, entry);
  }
  const e = entry;

  const run = async (): Promise<T> => {
    const creds = getCredentials(sid); // also enforces expiry
    if (!creds) {
      await closeConnection(sid);
      throw new SessionGone();
    }
    clearTimeout(e.timer);
    if (!e.client || !e.client.usable) {
      if (e.client) await closeImap(e.client);
      const client = await openImap(creds);
      client.on("close", () => {
        if (e.client === client) e.client = null;
      });
      e.client = client;
    }
    try {
      return await fn(e.client);
    } finally {
      e.timer = setTimeout(() => void closeConnection(sid), IDLE_MS);
      e.timer.unref?.();
    }
  };

  const result = e.chain.then(run);
  e.chain = result.catch(() => undefined);
  return result;
}
