import { describe, expect, it } from "vitest";
import { Limiter } from "@/lib/rate-limit";

const MIN = 60_000;
const opts = { max: 3, windowMs: 10 * MIN, lockBaseMs: 5 * MIN, lockMaxMs: 20 * MIN };

describe("Limiter", () => {
  it("allows until max hits, then locks", () => {
    const l = new Limiter(opts);
    l.hit("k", 0);
    l.hit("k", 1);
    expect(l.check("k", 2).ok).toBe(true);
    l.hit("k", 3);
    const c = l.check("k", 4);
    expect(c.ok).toBe(false);
    expect(c.retryAfterSec).toBeGreaterThan(0);
  });

  it("unlocks after the lock period", () => {
    const l = new Limiter(opts);
    for (let i = 0; i < 3; i++) l.hit("k", i);
    expect(l.check("k", 5 * MIN + 10).ok).toBe(true);
  });

  it("doubles the lock on repeat offences, capped at lockMaxMs", () => {
    const l = new Limiter(opts);
    let t = 0;
    const lockLengths: number[] = [];
    for (let strike = 0; strike < 4; strike++) {
      for (let i = 0; i < 3; i++) l.hit("k", t++);
      lockLengths.push(l.check("k", t).retryAfterSec * 1000);
      t += 21 * MIN; // wait out any lock
    }
    expect(lockLengths[0]!).toBeLessThanOrEqual(5 * MIN);
    expect(lockLengths[1]!).toBeGreaterThan(lockLengths[0]!);
    expect(lockLengths[3]!).toBeLessThanOrEqual(20 * MIN);
  });

  it("keeps keys independent and reset clears a key", () => {
    const l = new Limiter(opts);
    for (let i = 0; i < 3; i++) l.hit("a", i);
    expect(l.check("b", 5).ok).toBe(true);
    l.reset("a");
    expect(l.check("a", 5).ok).toBe(true);
  });

  it("forgets old hits outside the window", () => {
    const l = new Limiter(opts);
    l.hit("k", 0);
    l.hit("k", 1);
    l.hit("k", 11 * MIN); // window expired, count restarts
    expect(l.check("k", 11 * MIN + 1).ok).toBe(true);
  });
});
