import nodemailer from "nodemailer";
import { getConfig } from "../config";
import { MailError, type Credentials } from "./imap";

/** Confirms SMTP login for a mailbox without sending anything. Used before the first send (Phase 2). */
export async function verifySmtpLogin({ email, password }: Credentials): Promise<void> {
  const { smtp } = getConfig();
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: email, pass: password },
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  try {
    await transport.verify();
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "EAUTH") throw new MailError("auth", code);
    if (code && ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNREFUSED", "EDNS", "ENOTFOUND"].includes(code)) {
      throw new MailError("unreachable", code);
    }
    throw new MailError("unknown", code);
  } finally {
    transport.close();
  }
}
