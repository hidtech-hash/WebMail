"use client";

import { useState } from "react";
import { addressLabel, displayName, formatBytes, formatFullDate, initials } from "@/lib/client/format";
import type { MessageDetail } from "@/lib/mail/types";
import Icon from "./Icon";
import { Avatar, IconButton } from "./ui";

export default function MessageView({
  detail, state, error, onBack, onReply, onReplyAll, onForward, onDelete, onUnread, onRetry,
}: {
  detail: MessageDetail | null;
  state: "idle" | "loading" | "ready" | "error";
  error: string;
  onBack: () => void;
  onReply: () => void;
  onReplyAll: () => void;
  onForward: () => void;
  onDelete: () => void;
  onUnread: () => void;
  onRetry: () => void;
}) {
  const [remote, setRemote] = useState<string | null>(null); // message key for which remote images are allowed
  const key = detail ? `${detail.folder}:${detail.uid}` : "";
  const showRemote = remote === key;

  if (state === "idle") {
    return (
      <div className="hidden h-full flex-col items-center justify-center bg-slate-50 text-sm text-slate-500 md:flex">
        <Icon name="mail" className="mb-3 h-12 w-12 text-slate-300" />
        Select a message to read it
      </div>
    );
  }

  const q = detail ? `folder=${encodeURIComponent(detail.folder)}&uid=${detail.uid}` : "";

  return (
    <section className="flex h-full min-h-0 flex-col bg-white" aria-label="Message">
      <div className="flex items-center gap-1 border-b border-slate-200 px-2 py-1.5">
        <IconButton icon="left" label="Back to list" onClick={onBack} className="md:hidden" />
        <IconButton icon="reply" label="Reply" onClick={onReply} disabled={!detail} />
        <IconButton icon="replyAll" label="Reply all" onClick={onReplyAll} disabled={!detail} />
        <IconButton icon="forward" label="Forward" onClick={onForward} disabled={!detail} />
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <IconButton icon="inbox" label="Mark as unread" onClick={onUnread} disabled={!detail} />
        <IconButton icon="trash" label="Delete" onClick={onDelete} disabled={!detail} />
        <IconButton
          icon="printer"
          label="Print"
          onClick={() => window.open(`/api/mail/body?${q}&print=1${showRemote ? "&remote=1" : ""}`, "_blank", "noopener")}
          disabled={!detail}
        />
      </div>

      {state === "loading" && (
        <div className="animate-pulse space-y-3 p-5" aria-busy="true" aria-label="Loading message">
          <div className="h-5 w-2/3 rounded bg-slate-200" />
          <div className="h-3 w-1/3 rounded bg-slate-100" />
          <div className="h-40 rounded bg-slate-100" />
        </div>
      )}

      {state === "error" && (
        <div role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p>{error}</p>
          <button onClick={onRetry} className="mt-2 font-semibold underline">Try again</button>
        </div>
      )}

      {state === "ready" && detail && (
        <>
          <header className="space-y-3 border-b border-slate-200 px-5 py-4">
            <h1 className="text-lg font-semibold leading-snug text-slate-900">{detail.subject || "(no subject)"}</h1>
            <div className="flex items-start gap-3">
              <Avatar text={initials(detail.from)} />
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate">
                  <span className="font-semibold text-slate-900">{displayName(detail.from)}</span>{" "}
                  <span className="text-slate-500">&lt;{detail.from?.address}&gt;</span>
                </p>
                <p className="truncate text-slate-600">to {detail.to.map(addressLabel).join(", ") || "undisclosed recipients"}</p>
                {detail.cc.length > 0 && <p className="truncate text-slate-600">cc {detail.cc.map(addressLabel).join(", ")}</p>}
              </div>
              <time className="shrink-0 text-xs text-slate-500" dateTime={detail.date ?? undefined}>{formatFullDate(detail.date)}</time>
            </div>
          </header>

          {detail.remoteImages > 0 && !showRemote && (
            <div className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900">
              <span className="flex-1">Images from the internet are blocked to protect your privacy and stop senders tracking when you open mail.</span>
              <button onClick={() => setRemote(key)} className="shrink-0 font-semibold underline">Show images</button>
            </div>
          )}

          <iframe
            key={`${key}:${showRemote}`}
            title="Message content"
            src={`/api/mail/body?${q}${showRemote ? "&remote=1" : ""}`}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            className="min-h-[240px] w-full flex-1 border-0 bg-white"
          />

          {detail.attachments.length > 0 && (
            <footer className="border-t border-slate-200 px-5 py-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                {detail.attachments.length} attachment{detail.attachments.length === 1 ? "" : "s"}
              </p>
              <ul className="flex flex-wrap gap-2">
                {detail.attachments.map((a) => (
                  <li key={a.index}>
                    <a
                      href={`/api/mail/attachment?${q}&index=${a.index}`}
                      download
                      className="flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                    >
                      <Icon name="clip" className="h-4 w-4 text-slate-500" />
                      <span className="max-w-[14rem] truncate">{a.filename}</span>
                      <span className="text-xs text-slate-500">{formatBytes(a.size)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </footer>
          )}
        </>
      )}
    </section>
  );
}
