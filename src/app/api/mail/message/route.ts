import type { NextRequest } from "next/server";
import { errorResponse, guard, intParam, jsonResponse } from "@/lib/mail/errors";
import { sanitizeEmailHtml } from "@/lib/mail/html";
import { buildCidMap, loadMessage, toDetail } from "@/lib/mail/message";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if ("status" in g) return g;
  try {
    const sp = req.nextUrl.searchParams;
    const folder = sp.get("folder") ?? "";
    const uid = intParam(sp.get("uid"), "uid");
    const parsed = await loadMessage(g.sid, folder, uid);
    const remote =
      typeof parsed.html === "string"
        ? sanitizeEmailHtml(parsed.html, { allowRemoteImages: false, cid: buildCidMap(parsed) }).remoteBlocked
        : 0;
    return jsonResponse(toDetail(parsed, folder, uid, remote));
  } catch (e) {
    return errorResponse(e);
  }
}
