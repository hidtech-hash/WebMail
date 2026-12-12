import { z } from "zod";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const schema = z.object({
  APP_URL: z.string().url(),
  ALLOWED_EMAIL_DOMAIN: z.string().min(3).default("ukservices.co.in"),
  TRUST_PROXY: bool.default("false"),
  IMAP_HOST: z.string().min(1).default("imap.hostinger.com"),
  IMAP_PORT: z.coerce.number().int().positive().default(993),
  IMAP_SECURE: bool.default("true"),
  SMTP_HOST: z.string().min(1).default("smtp.hostinger.com"),
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_SECURE: bool.default("true"),
  SESSION_TTL_HOURS: z.coerce.number().positive().default(8),
  SESSION_REMEMBER_TTL_DAYS: z.coerce.number().positive().default(7),
  SESSION_IDLE_MINUTES: z.coerce.number().positive().default(120),
  MAX_ATTACHMENT_MB: z.coerce.number().positive().default(25),
  MAX_OUTGOING_MB: z.coerce.number().positive().default(25),
  MAX_RECIPIENTS: z.coerce.number().int().positive().default(100),
  DAILY_SEND_LIMIT: z.coerce.number().int().positive().default(100),
});

export interface Config {
  appOrigin: string;
  secureCookies: boolean;
  allowedDomain: string;
  trustProxy: boolean;
  imap: { host: string; port: number; secure: boolean };
  smtp: { host: string; port: number; secure: boolean };
  session: { ttlMs: number; rememberTtlMs: number; idleMs: number };
  limits: { maxAttachmentBytes: number; maxTotalBytes: number; maxRecipients: number; dailySends: number };
}

let cached: Config | null = null;

/** Parsed lazily so `next build` does not need production secrets. */
export function getConfig(): Config {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // Names only: never echo values.
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))].join(", ");
    throw new Error(`Invalid or missing environment variables: ${names}`);
  }
  const e = parsed.data;
  const url = new URL(e.APP_URL);
  cached = {
    appOrigin: url.origin,
    secureCookies: url.protocol === "https:",
    allowedDomain: e.ALLOWED_EMAIL_DOMAIN.toLowerCase().replace(/^@/, ""),
    trustProxy: e.TRUST_PROXY,
    imap: { host: e.IMAP_HOST, port: e.IMAP_PORT, secure: e.IMAP_SECURE },
    smtp: { host: e.SMTP_HOST, port: e.SMTP_PORT, secure: e.SMTP_SECURE },
    session: {
      ttlMs: e.SESSION_TTL_HOURS * 3_600_000,
      rememberTtlMs: e.SESSION_REMEMBER_TTL_DAYS * 86_400_000,
      idleMs: e.SESSION_IDLE_MINUTES * 60_000,
    },
    limits: {
      maxAttachmentBytes: e.MAX_ATTACHMENT_MB * 1024 * 1024,
      // Hostinger allows 35 MB outgoing; base64 adds ~33%, so keep raw files at or under 25 MB.
      maxTotalBytes: e.MAX_OUTGOING_MB * 1024 * 1024,
      maxRecipients: e.MAX_RECIPIENTS,
      dailySends: e.DAILY_SEND_LIMIT,
    },
  };
  return cached;
}
