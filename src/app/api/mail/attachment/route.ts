import { NextResponse, type NextRequest } from "next/server";
import { errorResponse, guard, HttpError, intParam } from "@/lib/mail/errors";
import { loadMessage } from "@/lib/mail/message";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const safeName = (n: string) => n.replace(/[\r\n"\\/<>:|?*\x00-\x1f]/g, "_").slice(0, 180) || "attachment";

export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if ("status" in g) return g;
  try {
    const sp = req.nextUrl.searchParams;
    const folder = sp.get("folder") ?? "";
    const uid = intParam(sp.get("uid"), "uid");
    const index = intParam(sp.get("index"), "index", 0, 10_000);

    const parsed = await loadMessage(g.sid, folder, uid);
    const a = parsed.attachments[index];
    if (!a) throw new HttpError(404, "Attachment not found.");

    const name = safeName(a.filename || `attachment-${index + 1}`);
    const type = /^[\w.+-]+\/[\w.+-]+$/.test(a.contentType) ? a.contentType : "application/octet-stream";
    return new NextResponse(new Uint8Array(a.content), {
      headers: {
        "Content-Type": type,
        // Always a download, never rendered in our origin; sandbox CSP as a second lock.
        "Content-Disposition": `attachment; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "Content-Security-Policy": "sandbox; default-src 'none'",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Length": String(a.content.length),
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
