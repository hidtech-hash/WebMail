// Edge-safe: imported by middleware, so no Node-only imports here.
export const SESSION_COOKIE_SECURE = "__Host-uks_session";
export const SESSION_COOKIE_DEV = "uks_session";

// Hostinger limits concurrent IMAP connections, so cap live sessions per mailbox.
export const MAX_SESSIONS_PER_MAILBOX = 5;
