interface Entry {
  count: number;
  windowStart: number;
  lockedUntil: number;
  strikes: number;
}

export interface LimiterOptions {
  /** Hits within `windowMs` that trigger a lock. */
  max: number;
  windowMs: number;
  /** First lock lasts lockBaseMs; each further strike doubles it, up to lockMaxMs. */
  lockBaseMs: number;
  lockMaxMs: number;
}

export class Limiter {
  private entries = new Map<string, Entry>();
  constructor(private o: LimiterOptions) {}

  check(key: string, now = Date.now()): { ok: boolean; retryAfterSec: number } {
    const e = this.entries.get(key);
    if (e && now < e.lockedUntil) return { ok: false, retryAfterSec: Math.ceil((e.lockedUntil - now) / 1000) };
    return { ok: true, retryAfterSec: 0 };
  }

  hit(key: string, now = Date.now()): void {
    let e = this.entries.get(key);
    if (!e) {
      e = { count: 0, windowStart: now, lockedUntil: 0, strikes: 0 };
      this.entries.set(key, e);
    }
    if (now >= e.lockedUntil && now - e.windowStart > this.o.windowMs) {
      e.count = 0;
      e.windowStart = now;
    }
    e.count += 1;
    if (e.count >= this.o.max) {
      e.strikes += 1;
      e.lockedUntil = now + Math.min(this.o.lockBaseMs * 2 ** (e.strikes - 1), this.o.lockMaxMs);
      e.count = 0;
      e.windowStart = now;
    }
  }

  reset(key: string): void {
    this.entries.delete(key);
  }

  sweep(now = Date.now()): void {
    const idle = Math.max(this.o.windowMs, this.o.lockMaxMs) * 2;
    for (const [k, e] of this.entries) {
      if (now >= e.lockedUntil && now - e.windowStart > idle) this.entries.delete(k);
    }
  }
}

const MIN = 60_000;
const g = globalThis as unknown as {
  __uksLimiters?: { ip: Limiter; pair: Limiter; email: Limiter };
  __uksLimiterSweep?: NodeJS.Timeout;
};

/**
 * ip    – every login attempt from one address (stops one machine hammering the form)
 * pair  – failed attempts for one mailbox from one address (stops guessing)
 * email – failed attempts for one mailbox from anywhere (slows distributed guessing,
 *         with a high ceiling so an outsider cannot easily lock a real user out)
 */
export const limiters = (g.__uksLimiters ??= {
  ip: new Limiter({ max: 30, windowMs: 15 * MIN, lockBaseMs: 5 * MIN, lockMaxMs: 60 * MIN }),
  pair: new Limiter({ max: 5, windowMs: 15 * MIN, lockBaseMs: 5 * MIN, lockMaxMs: 60 * MIN }),
  email: new Limiter({ max: 20, windowMs: 60 * MIN, lockBaseMs: 5 * MIN, lockMaxMs: 60 * MIN }),
});

if (!g.__uksLimiterSweep) {
  g.__uksLimiterSweep = setInterval(() => Object.values(limiters).forEach((l) => l.sweep()), 5 * MIN);
  g.__uksLimiterSweep.unref?.();
}
