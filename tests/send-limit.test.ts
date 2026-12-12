import { beforeEach, describe, expect, it } from "vitest";
import { canSend, claimSend, finishSend, recordSend, releaseSend, sendsUsed } from "@/lib/mail/send-limit";

const T0 = 1_000_000_000_000;
const HOUR = 3_600_000;

beforeEach(() => {
  const g = globalThis as { __uksSends?: Map<string, number[]>; __uksSendKeys?: Map<string, unknown> };
  g.__uksSends?.clear();
  g.__uksSendKeys?.clear();
});

describe("daily send limit", () => {
  it("allows 100 sends in 24h, then refuses, then recovers", () => {
    for (let i = 0; i < 100; i++) {
      expect(canSend("a@ukservices.co.in", T0 + i)).toBe(true);
      recordSend("a@ukservices.co.in", T0 + i);
    }
    expect(canSend("a@ukservices.co.in", T0 + 1000)).toBe(false);
    expect(sendsUsed("a@ukservices.co.in", T0 + 1000)).toBe(100);
    expect(canSend("a@ukservices.co.in", T0 + 25 * HOUR)).toBe(true);
  });

  it("counts each mailbox separately", () => {
    for (let i = 0; i < 100; i++) recordSend("a@ukservices.co.in", T0);
    expect(canSend("b@ukservices.co.in", T0)).toBe(true);
  });
});

describe("send idempotency", () => {
  it("a retry of the same id returns the first result instead of sending again", () => {
    expect(claimSend("a@ukservices.co.in", "id-12345678", T0).state).toBe("new");
    expect(claimSend("a@ukservices.co.in", "id-12345678", T0 + 1).state).toBe("inflight");
    finishSend("a@ukservices.co.in", "id-12345678", { ok: true });
    const again = claimSend("a@ukservices.co.in", "id-12345678", T0 + 2);
    expect(again.state).toBe("done");
  });

  it("releasing after a failure allows a fresh attempt", () => {
    claimSend("a@ukservices.co.in", "id-12345678", T0);
    releaseSend("a@ukservices.co.in", "id-12345678");
    expect(claimSend("a@ukservices.co.in", "id-12345678", T0 + 1).state).toBe("new");
  });

  it("ids are scoped to the mailbox", () => {
    claimSend("a@ukservices.co.in", "id-12345678", T0);
    expect(claimSend("b@ukservices.co.in", "id-12345678", T0).state).toBe("new");
  });
});
