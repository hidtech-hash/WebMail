import { getConfig } from "./config";

/**
 * Behind Nginx we trust X-Real-IP (set from $remote_addr, so a client cannot forge it).
 * Without TRUST_PROXY every request shares the "unknown" bucket: fine for local dev,
 * not for production.
 */
export function getClientIp(req: Request): string {
  if (getConfig().trustProxy) {
    const v = req.headers.get("x-real-ip")?.trim();
    if (v && v.length <= 64) return v;
  }
  return "unknown";
}

/** CSRF defence for state-changing routes: browsers always send Origin on cross-site POSTs. */
export function isSameOrigin(req: Request): boolean {
  const got = req.headers.get("origin");
  const expected = getConfig().appOrigin;
  if (got !== expected) console.warn(`[origin-check] rejected: got ${got}, expected ${expected}`);
  return got === expected;
}
