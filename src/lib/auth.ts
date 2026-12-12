import { cookies } from "next/headers";
import { getConfig } from "./config";
import { SESSION_COOKIE_DEV, SESSION_COOKIE_SECURE } from "./constants";
import { getSession, type PublicSession } from "./session";

export function sessionCookieName(): string {
  return getConfig().secureCookies ? SESSION_COOKIE_SECURE : SESSION_COOKIE_DEV;
}

export function sessionCookieOptions(maxAgeSec?: number | null) {
  return {
    httpOnly: true,
    secure: getConfig().secureCookies,
    sameSite: "lax" as const,
    path: "/",
    ...(maxAgeSec ? { maxAge: maxAgeSec } : {}),
  };
}

export async function getSessionId(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(sessionCookieName())?.value ?? null;
}

export async function getCurrentSession(): Promise<PublicSession | null> {
  const id = await getSessionId();
  return id ? getSession(id) : null;
}
