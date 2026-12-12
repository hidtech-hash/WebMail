import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_DEV, SESSION_COOKIE_SECURE } from "@/lib/constants";

// Tightened further in Phase 5 (nonce-based script-src). The email-body route
// (/api/mail/body) is excluded from the matcher: it sends its own, stricter policy.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Cheap first gate: no cookie, no mailbox pages. The cookie's session is validated
// against the server-side store in the page itself (middleware cannot see that store).
export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/mail")) {
    const hasCookie = req.cookies.has(SESSION_COOKIE_SECURE) || req.cookies.has(SESSION_COOKIE_DEV);
    if (!hasCookie) {
      const url = req.nextUrl.clone(); // keeps the public Host that Nginx forwards
      url.pathname = "/login";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }
  const res = NextResponse.next();
  if (path.startsWith("/mail")) res.headers.set("Cache-Control", "no-store");
  if (process.env.NODE_ENV === "production") res.headers.set("Content-Security-Policy", CSP);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|api/mail/body).*)"] };
