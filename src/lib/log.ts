export type AuditEvent =
  | "login_success"
  | "login_failure"
  | "login_blocked"
  | "login_server_error"
  | "logout";

/**
 * Structured audit line on stdout (PM2/systemd collect it).
 * The field list is deliberately closed: there is nowhere to put a password.
 */
export function audit(event: AuditEvent, fields: { email?: string; ip?: string; reason?: string } = {}): void {
  console.log(JSON.stringify({ ts: new Date().toISOString(), type: "audit", event, ...fields }));
}
