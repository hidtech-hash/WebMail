import type { FetchMessageObject, MailboxObject, SearchObject } from "imapflow";
import type { NextRequest } from "next/server";
import { errorResponse, guard, intParam, jsonResponse } from "@/lib/mail/errors";
import { resolveFolder } from "@/lib/mail/folders";
import { withMailbox } from "@/lib/mail/pool";
import { SUMMARY_QUERY, toSummary } from "@/lib/mail/summary";
import type { MessagesResponse } from "@/lib/mail/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

export async function GET(req: NextRequest) {
  const g = guard(req, false);
  if ("status" in g) return g;
  try {
    const sp = req.nextUrl.searchParams;
    const page = sp.has("page") ? intParam(sp.get("page"), "page", 1, 100_000) : 1;
    const filter = sp.get("filter") ?? "all";
    const q = (sp.get("q") ?? "").trim().slice(0, 200);

    const result = await withMailbox(g.sid, async (client): Promise<MessagesResponse> => {
      const folder = await resolveFolder(client, sp.get("folder"));
      const lock = await client.getMailboxLock(folder.path, { readOnly: true });
      try {
        const msgs: FetchMessageObject[] = [];
        let total: number;

        if (filter !== "all" || q) {
          const search: SearchObject = {};
          if (filter === "unread") search.seen = false;
          if (filter === "starred") search.flagged = true;
          if (q) search.or = [{ subject: q }, { from: q }, { to: q }]; // headers only: cheap on large mailboxes
          const found = (await client.search(search, { uid: true })) || [];
          found.sort((a, b) => b - a);
          total = found.length;
          const slice = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
          if (slice.length) for await (const m of client.fetch(slice, SUMMARY_QUERY, { uid: true })) msgs.push(m);
        } else {
          total = (client.mailbox as MailboxObject).exists;
          const end = total - (page - 1) * PAGE_SIZE;
          const start = Math.max(1, end - PAGE_SIZE + 1);
          if (end >= 1) for await (const m of client.fetch(`${start}:${end}`, SUMMARY_QUERY)) msgs.push(m);
        }

        msgs.sort((a, b) => b.uid - a.uid);
        return { folder: folder.path, total, page, pageSize: PAGE_SIZE, messages: msgs.map(toSummary) };
      } finally {
        lock.release();
      }
    });
    return jsonResponse(result);
  } catch (e) {
    return errorResponse(e);
  }
}
