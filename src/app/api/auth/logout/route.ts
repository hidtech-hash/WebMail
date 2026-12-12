import { NextResponse, type NextRequest } from "next/server";
import { sessionCookieName, sessionCookieOptions } from "@/lib/auth";
import { audit } from "@/lib/log";
import { getClientIp, isSameOrigin } from "@/lib/request";
import { closeConnection } from "@/lib/mail/pool";
import { destroySession, getSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!isSameOrigin(req)) return NextResponse.json({ error: "Request not allowed." }, { status: 403 });

  const id = req.cookies.get(sessionCookieName())?.value;
  if (id) {
    const s = getSession(id);
    destroySession(id);
    await closeConnection(id);
    if (s) audit("logout", { email: s.email, ip: getClientIp(req) });
  }
  const res = NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(sessionCookieName(), "", { ...sessionCookieOptions(), maxAge: 0 });
  return res;
}
