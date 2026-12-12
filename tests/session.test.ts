import { beforeEach, describe, expect, it } from "vitest";
import { MAX_SESSIONS_PER_MAILBOX } from "@/lib/constants";
import { createSession, destroySession, getCredentials, getSession } from "@/lib/session";

const T0 = 1_000_000_000_000;
const HOUR = 3_600_000;
const MIN = 60_000;

beforeEach(() => {
  (globalThis as { __uksSessions?: Map<string, unknown> }).__uksSessions?.clear();
});

describe("sessions", () => {
  it("creates a session and returns credentials only through getCredentials", () => {
    const { id } = createSession({ email: "A@ukservices.co.in", password: "pw", remember: false }, T0);
    const pub = getSession(id, T0 + 1);
    expect(pub?.email).toBe("a@ukservices.co.in");
    expect(JSON.stringify(pub)).not.toContain("pw");
    expect(getCredentials(id, T0 + 2)).toEqual({ email: "a@ukservices.co.in", password: "pw" });
  });

  it("does not expose one user's session to another id", () => {
    const a = createSession({ email: "a@ukservices.co.in", password: "pa", remember: false }, T0);
    const b = createSession({ email: "b@ukservices.co.in", password: "pb", remember: false }, T0);
    expect(getCredentials(a.id, T0)?.password).toBe("pa");
    expect(getCredentials(b.id, T0)?.password).toBe("pb");
    expect(getSession("not-a-real-id", T0)).toBeNull();
  });

  it("expires after the absolute TTL (8h default)", () => {
    const { id } = createSession({ email: "a@ukservices.co.in", password: "pw", remember: false }, T0);
    // keep it active so the idle timeout does not fire first
    for (let t = T0; t < T0 + 8 * HOUR; t += 60 * MIN) expect(getSession(id, t)).not.toBeNull();
    expect(getSession(id, T0 + 8 * HOUR + 1)).toBeNull();
  });

  it("expires non-remember sessions after the idle timeout (120 min default)", () => {
    const { id } = createSession({ email: "a@ukservices.co.in", password: "pw", remember: false }, T0);
    expect(getSession(id, T0 + 121 * MIN)).toBeNull();
  });

  it("remember sessions ignore idle time and get a persistent cookie age", () => {
    const r = createSession({ email: "a@ukservices.co.in", password: "pw", remember: true }, T0);
    expect(r.maxAgeSec).toBe(7 * 24 * 3600);
    expect(getSession(r.id, T0 + 3 * 24 * HOUR)).not.toBeNull();
    const n = createSession({ email: "b@ukservices.co.in", password: "pw", remember: false }, T0);
    expect(n.maxAgeSec).toBeNull();
  });

  it("destroys sessions", () => {
    const { id } = createSession({ email: "a@ukservices.co.in", password: "pw", remember: false }, T0);
    destroySession(id);
    expect(getCredentials(id, T0)).toBeNull();
  });

  it("caps live sessions per mailbox by evicting the oldest", () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_SESSIONS_PER_MAILBOX + 2; i++) {
      ids.push(createSession({ email: "a@ukservices.co.in", password: "pw", remember: false }, T0 + i).id);
    }
    expect(getSession(ids[0]!, T0 + 100)).toBeNull();
    expect(getSession(ids[1]!, T0 + 100)).toBeNull();
    expect(getSession(ids[ids.length - 1]!, T0 + 100)).not.toBeNull();
  });
});
