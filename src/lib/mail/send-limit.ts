import { getConfig } from "../config";

/**
 * Rolling 24h send counter per mailbox, in memory. Hostinger enforces its own cap
 * (100/day on this plan); this one exists to warn and to refuse before the server does.
 * It resets on restart, so it is an early warning, not the source of truth.
 */
const DAY = 24 * 3600 * 1000;
const g = globalThis as unknown as {
  __uksSends?: Map<string, number[]>;
  __uksSendKeys?: Map<string, { at: number; result?: unknown }>;
};
const sends = (): Map<string, number[]> => (g.__uksSends ??= new Map());
const keys = (): Map<string, { at: number; result?: unknown }> => (g.__uksSendKeys ??= new Map());

function recent(email: string, now: number): number[] {
  const list = (sends().get(email) ?? []).filter((t) => now - t < DAY);
  sends().set(email, list);
  return list;
}

export function sendsUsed(email: string, now = Date.now()): number {
  return recent(email, now).length;
}

export function canSend(email: string, now = Date.now()): boolean {
  return sendsUsed(email, now) < getConfig().limits.dailySends;
}

export function recordSend(email: string, now = Date.now()): void {
  recent(email, now).push(now);
}

/**
 * Idempotency: the composer sends one id per message. A retry after a timeout or double click
 * returns the first result instead of mailing everyone again.
 */
const KEY_TTL = 15 * 60 * 1000;
export type Claim = { state: "new" } | { state: "inflight" } | { state: "done"; result: unknown };

export function claimSend(email: string, clientId: string, now = Date.now()): Claim {
  for (const [k, v] of keys()) if (now - v.at > KEY_TTL) keys().delete(k);
  const k = `${email}|${clientId}`;
  const e = keys().get(k);
  if (!e) {
    keys().set(k, { at: now });
    return { state: "new" };
  }
  return e.result !== undefined ? { state: "done", result: e.result } : { state: "inflight" };
}

export function finishSend(email: string, clientId: string, result: unknown): void {
  const k = `${email}|${clientId}`;
  const e = keys().get(k);
  if (e) {
    e.result = result;
    e.at = Date.now();
  }
}

export function releaseSend(email: string, clientId: string): void {
  keys().delete(`${email}|${clientId}`);
}
