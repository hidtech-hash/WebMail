import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Mailbox passwords are encrypted in memory with a random key generated when
 * the process starts. The key is never written to disk or to the environment,
 * so a heap/core dump of stored sessions is not directly readable, and a
 * restart makes every stored password permanently unrecoverable.
 */
export interface Sealed {
  iv: Buffer;
  tag: Buffer;
  data: Buffer;
}

const g = globalThis as unknown as { __uksKey?: Buffer };
const key = (): Buffer => (g.__uksKey ??= randomBytes(32));

/** `aad` (the session id) binds the ciphertext to its session. */
export function seal(plain: string, aad: string): Sealed {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(aad));
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { iv, tag: cipher.getAuthTag(), data };
}

export function open(sealed: Sealed, aad: string): string {
  const decipher = createDecipheriv("aes-256-gcm", key(), sealed.iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(sealed.tag);
  return Buffer.concat([decipher.update(sealed.data), decipher.final()]).toString("utf8");
}
