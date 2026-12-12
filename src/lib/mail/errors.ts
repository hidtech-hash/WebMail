import { NextResponse, type NextRequest } from "next/server";
import { sessionCookieName } from "../auth";
import { isSameOrigin } from "../request";
import { getSession } from "../session";
import { MailError } from "./imap";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** The stored session (or its decrypted credentials) is gone: the user must sign in again. */
export class SessionGone extends Error {}

export const noStore = { "Cache-Control": "no-store" };

export function jsonResponse(data: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(data, { status, headers: { ...noStore, ...headers } });
}

export type Guarded = { sid: string; email: string };

/** Every mailbox route starts here: origin check on writes, then a valid server-side session. */
export function guard(req: NextRequest, mutating: boolean): Guarded | NextResponse {
  if (mutating && !isSameOrigin(req)) return jsonResponse({ error: "Request not allowed." }, 403);
  const sid = req.cookies.get(sessionCookieName())?.value;
  const s = sid ? getSession(sid) : null;
  if (!sid || !s) return jsonResponse({ error: "Your session has expired. Please sign in again.", code: "session" }, 401);
  return { sid, email: s.email };
}

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof HttpError) return jsonResponse({ error: e.message }, e.status);
  if (e instanceof SessionGone || (e instanceof MailError && e.kind === "auth")) {
    return jsonResponse({ error: "Your session has expired. Please sign in again.", code: "session" }, 401);
  }
  if (e instanceof MailError && e.kind === "unreachable") {
    return jsonResponse({ error: "The mail server is not reachable right now. Please try again." }, 503);
  }
  // Names and codes only: server responses and message content never reach the logs.
  const name = e instanceof Error ? e.name : typeof e;
  const code = (e as { code?: string } | null)?.code ?? "";
  console.error(`[mail] unexpected error: ${name} ${code}`);
  return jsonResponse({ error: "Something went wrong while talking to the mail server." }, 500);
}

export function intParam(v: string | null, name: string, min = 1, max = Number.MAX_SAFE_INTEGER): number {
  const n = Number(v);
  if (!v || !Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Invalid ${name}.`);
  return n;
}
