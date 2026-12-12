import type { ImapFlow, ListResponse } from "imapflow";
import { HttpError } from "./errors";
import type { FolderInfo } from "./types";

export const SPECIAL = {
  inbox: "\\Inbox",
  sent: "\\Sent",
  drafts: "\\Drafts",
  junk: "\\Junk",
  trash: "\\Trash",
  archive: "\\Archive",
} as const;

export async function listFolders(client: ImapFlow): Promise<ListResponse[]> {
  const all = await client.list({ statusQuery: { messages: true, unseen: true } });
  return all.filter((f) => !f.flags.has("\\Noselect") && !f.flags.has("\\NonExistent"));
}

export function toFolderInfo(f: ListResponse): FolderInfo {
  return {
    path: f.path,
    name: f.path === "INBOX" ? "Inbox" : f.name,
    delimiter: f.delimiter,
    specialUse: f.path === "INBOX" ? SPECIAL.inbox : (f.specialUse ?? null),
    messages: f.status?.messages ?? 0,
    unseen: f.status?.unseen ?? 0,
  };
}

/** Folder names from the browser are only ever used if the server itself lists them. */
export async function resolveFolder(client: ImapFlow, path: string | null): Promise<ListResponse> {
  if (!path) throw new HttpError(400, "Missing folder.");
  const f = (await listFolders(client)).find((x) => x.path === path);
  if (!f) throw new HttpError(404, "Folder not found.");
  return f;
}

export function findSpecial(list: ListResponse[], use: string): ListResponse | undefined {
  if (use === SPECIAL.inbox) return list.find((f) => f.path === "INBOX");
  return list.find((f) => f.specialUse === use);
}
