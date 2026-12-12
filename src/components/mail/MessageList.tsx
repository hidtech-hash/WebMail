"use client";

import { displayName, formatListDate } from "@/lib/client/format";
import type { MessageSummary, MessagesResponse } from "@/lib/mail/types";
import Icon from "./Icon";
import { IconButton } from "./ui";

export type Filter = "all" | "unread" | "starred";

export default function MessageList({
  list, state, error, folderLabel, filter, query, previews, openUid, checked, busy,
  onFilter, onSearch, onRefresh, onPage, onOpen, onCheck, onCheckAll, onStar, onBulk,
}: {
  list: MessagesResponse | null;
  state: "loading" | "ready" | "error";
  error: string;
  folderLabel: string;
  filter: Filter;
  query: string;
  previews: Record<string, string>;
  openUid: number | null;
  checked: Set<number>;
  busy: boolean;
  onFilter: (f: Filter) => void;
  onSearch: (q: string) => void;
  onRefresh: () => void;
  onPage: (p: number) => void;
  onOpen: (m: MessageSummary) => void;
  onCheck: (uid: number, on: boolean) => void;
  onCheckAll: (on: boolean) => void;
  onStar: (m: MessageSummary) => void;
  onBulk: (a: "read" | "unread" | "delete") => void;
}) {
  const msgs = list?.messages ?? [];
  const allChecked = msgs.length > 0 && msgs.every((m) => checked.has(m.uid));
  const first = list && list.total > 0 ? (list.page - 1) * list.pageSize + 1 : 0;
  const last = list ? Math.min(list.total, list.page * list.pageSize) : 0;

  return (
    <section className="flex h-full min-h-0 flex-col bg-white" aria-label={`${folderLabel} messages`}>
      <div className="space-y-2 border-b border-slate-200 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSearch(String(new FormData(e.currentTarget).get("q") ?? "").trim());
          }}
          role="search"
          className="relative"
        >
          <Icon name="search" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            key={query}
            name="q"
            defaultValue={query}
            placeholder={`Search ${folderLabel.toLowerCase()} (sender, recipient, subject)`}
            aria-label="Search mail"
            className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pl-9 pr-9 text-sm focus:border-brand-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-600/20"
          />
          {query && (
            <button type="button" onClick={() => onSearch("")} aria-label="Clear search" className="absolute right-2 top-2 text-slate-400 hover:text-slate-700">
              <Icon name="x" className="h-4 w-4" />
            </button>
          )}
        </form>

        <div className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={allChecked}
            onChange={(e) => onCheckAll(e.target.checked)}
            aria-label="Select all on this page"
            className="mx-2 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
          />
          {checked.size > 0 ? (
            <>
              <span className="mr-1 text-xs font-medium text-slate-600">{checked.size} selected</span>
              <IconButton icon="mail" label="Mark as read" onClick={() => onBulk("read")} disabled={busy} />
              <IconButton icon="inbox" label="Mark as unread" onClick={() => onBulk("unread")} disabled={busy} />
              <IconButton icon="trash" label="Delete" onClick={() => onBulk("delete")} disabled={busy} />
            </>
          ) : (
            <>
              {(["all", "unread", "starred"] as Filter[]).map((f) => (
                <button
                  key={f}
                  onClick={() => onFilter(f)}
                  aria-pressed={filter === f}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${filter === f ? "bg-brand-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  {f === "all" ? "All" : f === "unread" ? "Unread" : "Starred"}
                </button>
              ))}
            </>
          )}
          <span className="flex-1" />
          <IconButton icon="refresh" label="Refresh" onClick={onRefresh} disabled={state === "loading"} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {state === "loading" && !list && (
          <ul aria-busy="true" aria-label="Loading messages">
            {Array.from({ length: 8 }).map((_, i) => (
              <li key={i} className="flex animate-pulse items-center gap-3 border-b border-slate-100 px-4 py-4">
                <div className="h-4 w-4 rounded bg-slate-200" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-1/3 rounded bg-slate-200" />
                  <div className="h-3 w-3/4 rounded bg-slate-100" />
                </div>
              </li>
            ))}
          </ul>
        )}

        {state === "error" && (
          <div role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <p>{error}</p>
            <button onClick={onRefresh} className="mt-2 font-semibold underline">Try again</button>
          </div>
        )}

        {state !== "error" && list && msgs.length === 0 && (
          <div className="px-6 py-16 text-center text-sm text-slate-500">
            <Icon name="inbox" className="mx-auto mb-3 h-10 w-10 text-slate-300" />
            {query ? `No messages match “${query}”.` : filter === "unread" ? "No unread messages." : filter === "starred" ? "No starred messages here." : `${folderLabel} is empty.`}
          </div>
        )}

        <ul>
          {msgs.map((m) => {
            const preview = previews[`${list?.folder}:${m.uid}`];
            const active = openUid === m.uid;
            return (
              <li
                key={m.uid}
                className={`group flex items-start gap-2 border-b border-slate-100 px-2 py-3 ${
                  active ? "bg-brand-50" : m.seen ? "bg-white hover:bg-slate-50" : "bg-white hover:bg-slate-50"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked.has(m.uid)}
                  onChange={(e) => onCheck(m.uid, e.target.checked)}
                  aria-label={`Select message from ${displayName(m.from)}`}
                  className="mx-2 mt-1 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
                />
                <button
                  onClick={() => onStar(m)}
                  aria-label={m.flagged ? "Remove star" : "Add star"}
                  aria-pressed={m.flagged}
                  className={m.flagged ? "mt-0.5 text-amber-500" : "mt-0.5 text-slate-300 hover:text-amber-400"}
                >
                  <Icon name="star" filled={m.flagged} className="h-[18px] w-[18px]" />
                </button>
                <button onClick={() => onOpen(m)} className="min-w-0 flex-1 pl-1 text-left" aria-current={active ? "true" : undefined}>
                  <span className="flex items-baseline gap-2">
                    {!m.seen && <span aria-label="Unread" className="h-2 w-2 shrink-0 rounded-full bg-brand-600" />}
                    <span className={`min-w-0 flex-1 truncate text-sm ${m.seen ? "text-slate-700" : "font-semibold text-slate-900"}`}>
                      {displayName(m.from)}
                    </span>
                    {m.hasAttachment && <Icon name="clip" className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                    <span className="shrink-0 text-xs text-slate-500">{formatListDate(m.date)}</span>
                  </span>
                  <span className={`block truncate text-sm ${m.seen ? "text-slate-600" : "font-medium text-slate-800"}`}>
                    {m.subject || "(no subject)"}
                  </span>
                  <span className="block truncate text-xs text-slate-500">{m.from?.address}{preview ? ` — ${preview}` : ""}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {list && list.total > 0 && (
        <div className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-xs text-slate-600">
          <span>{first}–{last} of {list.total}</span>
          <span className="flex items-center">
            <IconButton icon="left" label="Newer" onClick={() => onPage(list.page - 1)} disabled={list.page <= 1 || state === "loading"} />
            <IconButton icon="right" label="Older" onClick={() => onPage(list.page + 1)} disabled={last >= list.total || state === "loading"} />
          </span>
        </div>
      )}
    </section>
  );
}
