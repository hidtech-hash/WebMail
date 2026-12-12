import { describe, expect, it } from "vitest";
import { open, seal } from "@/lib/crypto";

describe("crypto", () => {
  it("round-trips a value", () => {
    expect(open(seal("s3cret-pässword", "sid"), "sid")).toBe("s3cret-pässword");
  });

  it("uses a fresh IV each time", () => {
    expect(seal("x", "sid").iv.equals(seal("x", "sid").iv)).toBe(false);
  });

  it("rejects a different session id (AAD mismatch)", () => {
    expect(() => open(seal("x", "sid-a"), "sid-b")).toThrow();
  });

  it("rejects tampered ciphertext", () => {
    const s = seal("hello", "sid");
    s.data[0] = (s.data[0] ?? 0) ^ 1;
    expect(() => open(s, "sid")).toThrow();
  });
});
