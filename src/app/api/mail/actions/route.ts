import type { NextRequest } from "next/server";
import { z } from "zod";
import { errorResponse, guard, HttpError, jsonResponse } from "@/lib/mail/errors";
import { findSpecial, listFolders, resolveFolder, SPECIAL } from "@/lib/mail/folders";
import { dropFromCache } from "@/lib/mail/message";
import { withMailbox } from "@/lib/mail/pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const body = z.object({
  folder: z.string().min(1).max(500),
  uids: z.array(z.number().int().positive()).min(1).max(100),
  action: z.enum(["read", "unread", "star", "unstar", "delete"]),
  // Required to permanently delete from Trash. The UI asks the user to confirm first.
  permanent: z.boolean().optional(),
});

export async function POST(req: NextRequest) {
  const g = guard(req, true);
  if ("status" in g) return g;
  try {
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new HttpError(400, "Invalid request.");
    const { folder: folderPath, uids, action, permanent } = parsed.data;

    await withMailbox(g.sid, async (client) => {
      const folder = await resolveFolder(client, folderPath);
      const lock = await client.getMailboxLock(folder.path);
      try {
        const opt = { uid: true };
        switch (action) {
          case "read":
            await client.messageFlagsAdd(uids, ["\\Seen"], opt);
            break;
          case "unread":
            await client.messageFlagsRemove(uids, ["\\Seen"], opt);
            break;
          case "star":
            await client.messageFlagsAdd(uids, ["\\Flagged"], opt);
            break;
          case "unstar":
            await client.messageFlagsRemove(uids, ["\\Flagged"], opt);
            break;
          case "delete": {
            if (folder.specialUse === SPECIAL.trash) {
              if (!permanent) throw new HttpError(400, "Permanent deletion must be confirmed.");
              await client.messageDelete(uids, opt);
            } else {
              const trash = findSpecial(await listFolders(client), SPECIAL.trash);
              if (!trash) throw new HttpError(409, "This mailbox has no Trash folder to move messages to.");
              await client.messageMove(uids, trash.path, opt);
            }
            break;
          }
        }
      } finally {
        lock.release();
      }
    });
    dropFromCache(g.sid, folderPath, uids);
    return jsonResponse({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
