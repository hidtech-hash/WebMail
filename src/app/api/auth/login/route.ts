import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { sessionCookieName, sessionCookieOptions } from "@/lib/auth";
import { getConfig } from "@/lib/config";
import { audit } from "@/lib/log";
import { MailError, verifyImapLogin } from "@/lib/mail/imap";
import { limiters } from "@/lib/rate-limit";
import { getClientIp, isSameOrigin } from "@/lib/request";
import { createSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  email: z.string().trim().toLowerCase().min(3).max(254).email(),
  password: z.string().min(1).max(256),
  remember: z.boolean().optional().default(false),
});

const json = (data: unknown, status: number, headers?: Record<string, string>) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return json({ error: "Request not allowed." }, 403);

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Enter your email address and password." }, 400);
  const { email, password, remember } = parsed.data;

  const ip = getClientIp(req);
  const { allowedDomain } = getConfig();

  // Throttle before touching the mail server.
  limiters.ip.hit(ip);
  const pairKey = `${ip}|${email}`;
  const blocked = [limiters.ip.check(ip), limiters.pair.check(pairKey), limiters.email.check(email)].find((c) => !c.ok);
  if (blocked) {
    audit("login_blocked", { email, ip });
    return json(
      { error: "Too many sign-in attempts. Please wait a few minutes and try again." },
      429,
      { "Retry-After": String(blocked.retryAfterSec) },
    );
  }

  if (!email.endsWith(`@${allowedDomain}`)) {
    return json({ error: `Use your @${allowedDomain} email address.` }, 400);
  }

  try {
    await verifyImapLogin({ email, password });
  } catch (e) {
    if (e instanceof MailError && e.kind === "auth") {
      limiters.pair.hit(pairKey);
      limiters.email.hit(email);
      audit("login_failure", { email, ip });
      return json({ error: "Incorrect email address or password." }, 401);
    }
    // Server-side/network trouble is not the user's fault: do not count it against them.
    audit("login_server_error", { email, ip, reason: e instanceof MailError ? `${e.kind}:${e.code ?? ""}` : "unknown" });
    return json({ error: "We could not reach the mail server. Please try again in a moment." }, 503);
  }

  limiters.pair.reset(pairKey);
  const { id, maxAgeSec } = createSession({ email, password, remember });
  audit("login_success", { email, ip });

  const res = json({ ok: true }, 200);
  res.cookies.set(sessionCookieName(), id, sessionCookieOptions(maxAgeSec));
  return res;
}
