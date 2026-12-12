import { ImapFlow } from "imapflow";
import { getConfig } from "../config";

export type MailErrorKind = "auth" | "unreachable" | "unknown";

/** Carries a classification only. The original error is dropped so server text never leaks. */
export class MailError extends Error {
  constructor(
    public kind: MailErrorKind,
    public code?: string,
  ) {
    super(`mail:${kind}`);
  }
}

const NETWORK_CODES = new Set([
  "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN",
  "EHOSTUNREACH", "ENETUNREACH", "EPIPE", "NoConnection", "ETIMEOUT",
]);

export function classifyImapError(e: unknown): MailError {
  const err = e as { authenticationFailed?: boolean; code?: string; message?: string } | null;
  if (err?.authenticationFailed) return new MailError("auth");
  if (err?.code && NETWORK_CODES.has(err.code)) return new MailError("unreachable", err.code);
  if (/timed? ?out|timeout/i.test(err?.message ?? "")) return new MailError("unreachable", err?.code);
  return new MailError("unknown", err?.code);
}

export interface Credentials {
  email: string;
  password: string;
}

function createClient({ email, password }: Credentials): ImapFlow {
  const { imap } = getConfig();
  const client = new ImapFlow({
    host: imap.host,
    port: imap.port,
    secure: imap.secure,
    auth: { user: email, pass: password },
    logger: false, // imapflow's logger can include protocol lines: keep it off
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
  });
  // Without a listener, a dropped socket would crash the process.
  client.on("error", () => {});
  return client;
}

async function disconnect(client: ImapFlow): Promise<void> {
  try {
    if (client.usable) await client.logout();
    else client.close();
  } catch {
    client.close();
  }
}

/** Confirms the credentials against the real mailbox. Throws MailError. */
export async function verifyImapLogin(creds: Credentials): Promise<void> {
  const client = createClient(creds);
  try {
    await client.connect();
  } catch (e) {
    throw classifyImapError(e);
  } finally {
    await disconnect(client);
  }
}

/**
 * Opens one short-lived connection for a single task.
 * Phase 2 replaces this with a managed per-session connection (IDLE, reuse, backoff).
 */
export async function withImap<T>(creds: Credentials, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
  const client = createClient(creds);
  try {
    await client.connect();
    return await fn(client);
  } catch (e) {
    if (e instanceof MailError) throw e;
    throw classifyImapError(e);
  } finally {
    await disconnect(client);
  }
}

/** Opens and returns a connected client. The caller owns it and must close it. */
export async function openImap(creds: Credentials): Promise<ImapFlow> {
  const client = createClient(creds);
  try {
    await client.connect();
    return client;
  } catch (e) {
    await disconnect(client);
    throw classifyImapError(e);
  }
}

export async function closeImap(client: ImapFlow): Promise<void> {
  await disconnect(client);
}
