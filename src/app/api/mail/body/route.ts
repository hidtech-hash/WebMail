import { randomBytes } from "node:crypto";
import type { AddressObject } from "mailparser";
import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, guard, intParam } from "@/lib/mail/errors";
import { escapeHtml, sanitizeEmailHtml, wrapDocument } from "@/lib/mail/html";
import { buildCidMap, loadMessage } from "@/lib/mail/message";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const addrText = (a: AddressObject | AddressObject[] | undefined): string =>
  escapeHtml((Array.isArray(a) ? a.map((x) => x.text).join(", ") : a?.text) ?? "");

/**
 * Serves one sanitised email body as its own document, meant for a sandboxed <iframe>.
 * Its CSP forbids scripts, forms, framing by other sites and (unless the reader opted in)
 * every network request. This route is excluded from the app-wide CSP in middleware.ts.
 */
export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if ("status" in g) return g;
  try {
    const sp = req.nextUrl.searchParams;
    const folder = sp.get("folder") ?? "";
    const uid = intParam(sp.get("uid"), "uid");
    const remote = sp.get("remote") === "1";
    const print = sp.get("print") === "1";

    const parsed = await loadMessage(g.sid, folder, uid);
    const source =
      typeof parsed.html === "string" ? parsed.html : typeof parsed.textAsHtml === "string" ? parsed.textAsHtml : "";
    const { html } = sanitizeEmailHtml(source.slice(0, 3_000_000), {
      allowRemoteImages: remote,
      cid: buildCidMap(parsed),
    });

    let header = "";
    let nonce: string | undefined;
    if (print) {
      nonce = randomBytes(16).toString("base64");
      header =
        `<div class="hdr"><h1>${escapeHtml(parsed.subject ?? "(no subject)")}</h1>` +
        `<div><b>From:</b> ${addrText(parsed.from)}</div>` +
        `<div><b>To:</b> ${addrText(parsed.to)}</div>` +
        (parsed.cc ? `<div><b>Cc:</b> ${addrText(parsed.cc)}</div>` : "") +
        `<div><b>Date:</b> ${parsed.date ? escapeHtml(parsed.date.toString()) : ""}</div></div>`;
    }

    const csp = [
      print ? "sandbox allow-scripts allow-modals" : "sandbox allow-popups allow-popups-to-escape-sandbox",
      "default-src 'none'",
      nonce ? `script-src 'nonce-${nonce}'` : "script-src 'none'",
      `img-src data:${remote ? " https:" : ""}`,
      "style-src 'unsafe-inline'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'self'",
    ].join("; ");

    return new NextResponse(wrapDocument(html, { header, nonce }), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": csp,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
