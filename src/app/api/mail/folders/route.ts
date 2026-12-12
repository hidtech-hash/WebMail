import type { NextRequest } from "next/server";
import { getConfig } from "@/lib/config";
import { errorResponse, guard, jsonResponse } from "@/lib/mail/errors";
import { listFolders, toFolderInfo } from "@/lib/mail/folders";
import { withMailbox } from "@/lib/mail/pool";
import { sendsUsed } from "@/lib/mail/send-limit";
import type { FoldersResponse } from "@/lib/mail/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if ("status" in g) return g;
  try {
    const { folders, quota } = await withMailbox(g.sid, async (client) => {
      const folders = (await listFolders(client)).map(toFolderInfo);
      let quota: FoldersResponse["quota"] = null;
      try {
        const q = await client.getQuota("INBOX");
        if (q && q.storage) quota = { used: q.storage.usage, limit: q.storage.limit };
      } catch {
        quota = null; // server does not report quota
      }
      return { folders, quota };
    });
    const { limits } = getConfig();
    const body: FoldersResponse = {
      folders,
      quota,
      limits: {
        sendsUsed: sendsUsed(g.email),
        sendsLimit: limits.dailySends,
        maxRecipients: limits.maxRecipients,
        maxAttachmentBytes: limits.maxAttachmentBytes,
        maxTotalBytes: limits.maxTotalBytes,
      },
    };
    return jsonResponse(body);
  } catch (e) {
    return errorResponse(e);
  }
}
