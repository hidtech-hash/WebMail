"use client";

import { formatBytes } from "@/lib/client/format";
import type { FolderInfo, FoldersResponse } from "@/lib/mail/types";
import Icon, { type IconName } from "./Icon";

const SPECIAL_ORDER = ["\\Inbox", "\\Sent", "\\Drafts", "\\Archive", "\\Junk", "\\Trash"];
const LABEL: Record<string, string> = {
  "\\Inbox": "Inbox", "\\Sent": "Sent", "\\Drafts": "Drafts", "\\Archive": "Archive", "\\Junk": "Spam", "\\Trash": "Trash",
};
const ICON: Record<string, IconName> = {
  "\\Inbox": "inbox", "\\Sent": "send", "\\Drafts": "file", "\\Archive": "folder", "\\Junk": "alert", "\\Trash": "trash",
};

export default function Sidebar({
  folders, current, quota, onSelect, onCompose,
}: {
  folders: FolderInfo[];
  current: string;
  quota: FoldersResponse["quota"];
  onSelect: (path: string) => void;
  onCompose: () => void;
}) {
  const special = SPECIAL_ORDER.flatMap((u) => folders.filter((f) => f.specialUse === u));
  const custom = folders.filter((f) => !f.specialUse || !SPECIAL_ORDER.includes(f.specialUse));

  const item = (f: FolderInfo) => {
    const active = f.path === current;
    const badge = f.specialUse === "\\Drafts" || f.specialUse === "\\Trash" || f.specialUse === "\\Sent" ? 0 : f.unseen;
    return (
      <li key={f.path}>
        <button
          onClick={() => onSelect(f.path)}
          aria-current={active ? "page" : undefined}
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm ${
            active ? "bg-brand-100 font-semibold text-brand-900" : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <Icon name={f.specialUse ? (ICON[f.specialUse] ?? "folder") : "folder"} className="h-[18px] w-[18px]" />
          <span className="flex-1 truncate text-left">{f.specialUse ? (LABEL[f.specialUse] ?? f.name) : f.name}</span>
          {badge > 0 && <span className="rounded-full bg-brand-700 px-2 py-0.5 text-xs font-semibold text-white">{badge}</span>}
        </button>
      </li>
    );
  };

  return (
    <nav aria-label="Mail folders" className="flex h-full flex-col gap-4 p-3">
      <button
        onClick={onCompose}
        className="flex items-center justify-center gap-2 rounded-xl bg-brand-800 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-brand-900"
      >
        <Icon name="edit" className="h-[18px] w-[18px]" /> Compose
      </button>
      <ul className="space-y-0.5">{special.map(item)}</ul>
      {custom.length > 0 && (
        <div>
          <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Folders</p>
          <ul className="space-y-0.5">{custom.map(item)}</ul>
        </div>
      )}
      {quota && quota.limit > 0 && (
        <div className="mt-auto px-3 pb-2 text-xs text-slate-500">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full bg-brand-600" style={{ width: `${Math.min(100, (quota.used / quota.limit) * 100)}%` }} />
          </div>
          <p className="mt-1.5">{formatBytes(quota.used)} of {formatBytes(quota.limit)} used</p>
        </div>
      )}
    </nav>
  );
}
