"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import SignOutButton from "@/app/mail/SignOutButton";
import Wordmark from "@/components/Wordmark";
import { ApiError, getJson, postJson } from "@/lib/client/api";
import { buildComposerInit } from "@/lib/client/compose";
import type { FolderInfo, FoldersResponse, Limits, MailAction, MessageDetail, MessageSummary, MessagesResponse, SendResult } from "@/lib/mail/types";
import Composer, { type ComposerInit } from "./Composer";
import Icon from "./Icon";
import MessageList, { type Filter } from "./MessageList";
import MessageView from "./MessageView";
import Sidebar from "./Sidebar";
import { ConfirmDialog, Toasts, type ConfirmState, type Toast } from "./ui";

const LABEL: Record<string, string> = { "\\Inbox": "Inbox", "\\Sent": "Sent", "\\Drafts": "Drafts", "\\Archive": "Archive", "\\Junk": "Spam", "\\Trash": "Trash" };
const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");
const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

export default function MailApp({ email }: { email: string }) {
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [quota, setQuota] = useState<FoldersResponse["quota"]>(null);
  const [limits, setLimits] = useState<Limits | null>(null);

  const [folder, setFolder] = useState("INBOX");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const [list, setList] = useState<MessagesResponse | null>(null);
  const [listState, setListState] = useState<"loading" | "ready" | "error">("loading");
  const [listError, setListError] = useState("");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  const [openUid, setOpenUid] = useState<number | null>(null);
  const [detail, setDetail] = useState<MessageDetail | null>(null);
  const [detailState, setDetailState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [detailError, setDetailError] = useState("");
  const [pane, setPane] = useState<"list" | "view">("list");

  const [composer, setComposer] = useState<(ComposerInit & { key: number }) | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const listReq = useRef(0);
  const listAbort = useRef<AbortController | null>(null);
  const previewAbort = useRef<AbortController | null>(null);
  const openRef = useRef<number | null>(null);
  const toastId = useRef(0);

  const current = folders.find((f) => f.path === folder);
  const folderLabel = current ? (current.specialUse ? (LABEL[current.specialUse] ?? current.name) : current.name) : "Inbox";

  const notify = useCallback((kind: Toast["kind"], text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : 4500);
  }, []);

  const loadFolders = useCallback(async () => {
    try {
      const r = await getJson<FoldersResponse>("/api/mail/folders");
      setFolders(r.folders);
      setQuota(r.quota);
      setLimits(r.limits);
    } catch {
      /* the list view reports connection problems */
    }
  }, []);

  const loadPreviews = useCallback(async (r: MessagesResponse) => {
    const need = r.messages.filter((m) => previewsRef.current[`${r.folder}:${m.uid}`] === undefined).map((m) => m.uid);
    if (!need.length) return;
    previewAbort.current?.abort();
    const ac = new AbortController();
    previewAbort.current = ac;
    try {
      const res = await getJson<{ previews: Record<number, string> }>(
        `/api/mail/previews?folder=${encodeURIComponent(r.folder)}&uids=${need.join(",")}`,
        ac.signal,
      );
      setPreviews((p) => {
        const next = { ...p };
        for (const uid of need) next[`${r.folder}:${uid}`] = res.previews[uid] ?? "";
        return next;
      });
    } catch {
      /* previews are optional */
    }
  }, []);
  const previewsRef = useRef(previews);
  previewsRef.current = previews;

  const loadList = useCallback(
    async (silent = false) => {
      listAbort.current?.abort();
      const ac = new AbortController();
      listAbort.current = ac;
      const id = ++listReq.current;
      if (!silent) setListState("loading");
      try {
        const qs = new URLSearchParams({ folder, page: String(page), filter });
        if (query) qs.set("q", query);
        const r = await getJson<MessagesResponse>(`/api/mail/messages?${qs}`, ac.signal);
        if (id !== listReq.current) return;
        setList(r);
        setListState("ready");
        setListError("");
        void loadPreviews(r);
      } catch (e) {
        if (isAbort(e) || id !== listReq.current) return;
        if (!silent || !list) {
          setListState("error");
          setListError(errText(e));
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [folder, page, filter, query, loadPreviews],
  );

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  // Keep the inbox fresh: every minute while the tab is visible, and when it regains focus.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      void loadFolders();
      void loadList(true);
    };
    const t = setInterval(tick, 60_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [loadFolders, loadList]);

  const resetView = () => {
    setPage(1);
    setList(null);
    setChecked(new Set());
    setOpenUid(null);
    openRef.current = null;
    setDetail(null);
    setDetailState("idle");
    setPane("list");
  };

  const selectFolder = (path: string) => {
    setFolder(path);
    setFilter("all");
    setQuery("");
    resetView();
    setDrawer(false);
  };

  const patchMessage = (uid: number, patch: Partial<MessageSummary>) =>
    setList((l) => (l ? { ...l, messages: l.messages.map((m) => (m.uid === uid ? { ...m, ...patch } : m)) } : l));

  const act = async (action: MailAction, uids: number[], permanent?: boolean) => {
    setBusy(true);
    try {
      await postJson("/api/mail/actions", { folder, uids, action, permanent });
    } finally {
      setBusy(false);
    }
  };

  const openMessage = async (m: MessageSummary) => {
    previewAbort.current?.abort();
    openRef.current = m.uid;
    setOpenUid(m.uid);
    setDetail(null);
    setDetailState("loading");
    setPane("view");
    try {
      const d = await getJson<MessageDetail>(`/api/mail/message?folder=${encodeURIComponent(folder)}&uid=${m.uid}`);
      if (openRef.current !== m.uid) return;
      setDetail(d);
      setDetailState("ready");
      if (!m.seen) {
        patchMessage(m.uid, { seen: true });
        act("read", [m.uid]).then(loadFolders, () => patchMessage(m.uid, { seen: false }));
      }
    } catch (e) {
      if (openRef.current !== m.uid) return;
      setDetailError(errText(e));
      setDetailState("error");
    }
  };

  const toggleStar = async (m: MessageSummary) => {
    patchMessage(m.uid, { flagged: !m.flagged });
    try {
      await act(m.flagged ? "unstar" : "star", [m.uid]);
    } catch (e) {
      patchMessage(m.uid, { flagged: m.flagged });
      notify("error", errText(e));
    }
  };

  const closeView = () => {
    setPane("list");
    setOpenUid(null);
    openRef.current = null;
    setDetail(null);
    setDetailState("idle");
  };

  const deleteUids = (uids: number[]) => {
    const inTrash = current?.specialUse === "\\Trash";
    const go = async () => {
      try {
        await act("delete", uids, inTrash);
        if (openUid !== null && uids.includes(openUid)) closeView();
        setChecked(new Set());
        notify("success", inTrash ? "Deleted permanently." : `Moved to Trash.`);
        void loadList(true);
        void loadFolders();
      } catch (e) {
        notify("error", errText(e));
      }
    };
    if (inTrash) {
      setConfirm({
        title: "Delete permanently?",
        body: `${uids.length === 1 ? "This message" : `These ${uids.length} messages`} will be deleted for good. This can’t be undone.`,
        confirmLabel: "Delete forever",
        danger: true,
        onConfirm: () => void go(),
      });
    } else void go();
  };

  const bulk = async (a: "read" | "unread" | "delete") => {
    const uids = [...checked];
    if (!uids.length) return;
    if (a === "delete") return deleteUids(uids);
    uids.forEach((u) => patchMessage(u, { seen: a === "read" }));
    setChecked(new Set());
    try {
      await act(a, uids);
      void loadFolders();
    } catch (e) {
      notify("error", errText(e));
      void loadList(true);
    }
  };

  const markOpenUnread = async () => {
    if (!detail) return;
    patchMessage(detail.uid, { seen: false });
    try {
      await act("unread", [detail.uid]);
      void loadFolders();
      notify("info", "Marked as unread.");
    } catch (e) {
      notify("error", errText(e));
    }
  };

  const startCompose = (mode: "new" | "reply" | "replyAll" | "forward") => {
    const init: ComposerInit =
      mode === "new" || !detail
        ? { mode: "new", to: [], cc: [], subject: "", html: "", references: [], forwardAttachments: 0 }
        : buildComposerInit(mode, detail, email);
    setComposer({ ...init, key: Date.now() });
    setDrawer(false);
  };

  const onSent = (r: SendResult) => {
    setComposer(null);
    setLimits((l) => (l ? { ...l, sendsUsed: r.sendsUsed, sendsLimit: r.sendsLimit } : l));
    if (!r.savedToSent) notify("info", "Message sent, but a copy could not be saved to your Sent folder.");
    else notify("success", "Message sent.");
    if (r.sendsUsed >= r.sendsLimit * 0.8) notify("info", `${Math.max(0, r.sendsLimit - r.sendsUsed)} sends left in the next 24 hours.`);
    void loadFolders();
    if (current?.specialUse === "\\Sent") void loadList(true);
  };

  return (
    <div className="flex h-dvh flex-col bg-slate-50">
      <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-3 py-2">
        <button onClick={() => setDrawer(true)} aria-label="Open folders" className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 md:hidden">
          <Icon name="menu" />
        </button>
        <Wordmark />
        <span className="flex-1" />
        <span className="hidden max-w-[16rem] truncate text-sm text-slate-600 sm:inline">{email}</span>
        <SignOutButton />
      </header>

      <div className="relative flex min-h-0 flex-1">
        {drawer && <div className="fixed inset-0 z-30 bg-slate-900/40 md:hidden" onClick={() => setDrawer(false)} aria-hidden />}
        <aside
          className={`${drawer ? "fixed inset-y-0 left-0 z-40 w-64 bg-white shadow-xl" : "hidden"} overflow-y-auto md:static md:z-auto md:block md:w-60 md:shrink-0 md:border-r md:border-slate-200 md:bg-white md:shadow-none`}
        >
          <Sidebar folders={folders} current={folder} quota={quota} onSelect={selectFolder} onCompose={() => startCompose("new")} />
        </aside>

        <main className="flex min-w-0 flex-1">
          <div className={`${pane === "view" ? "hidden md:block" : "block"} w-full min-w-0 shrink-0 border-r border-slate-200 md:w-[22rem] lg:w-[26rem]`}>
            <MessageList
              list={list}
              state={listState}
              error={listError}
              folderLabel={folderLabel}
              filter={filter}
              query={query}
              previews={previews}
              openUid={openUid}
              checked={checked}
              busy={busy}
              onFilter={(f) => {
                setFilter(f);
                setPage(1);
                setChecked(new Set());
              }}
              onSearch={(q) => {
                setQuery(q);
                setPage(1);
                setChecked(new Set());
              }}
              onRefresh={() => {
                void loadFolders();
                void loadList();
              }}
              onPage={(p) => {
                setPage(p);
                setChecked(new Set());
              }}
              onOpen={(m) => void openMessage(m)}
              onCheck={(uid, on) =>
                setChecked((c) => {
                  const n = new Set(c);
                  if (on) n.add(uid);
                  else n.delete(uid);
                  return n;
                })
              }
              onCheckAll={(on) => setChecked(on ? new Set((list?.messages ?? []).map((m) => m.uid)) : new Set())}
              onStar={(m) => void toggleStar(m)}
              onBulk={(a) => void bulk(a)}
            />
          </div>
          <div className={`${pane === "view" ? "block" : "hidden md:block"} min-w-0 flex-1`}>
            <MessageView
              detail={detail}
              state={detailState}
              error={detailError}
              onBack={closeView}
              onReply={() => startCompose("reply")}
              onReplyAll={() => startCompose("replyAll")}
              onForward={() => startCompose("forward")}
              onDelete={() => detail && deleteUids([detail.uid])}
              onUnread={() => void markOpenUnread()}
              onRetry={() => list && void openMessage(list.messages.find((m) => m.uid === openUid) ?? ({ uid: openUid ?? 0, seen: true } as MessageSummary))}
            />
          </div>
        </main>
      </div>

      {composer && (
        <Composer
          key={composer.key}
          init={composer}
          from={email}
          limits={limits}
          onClose={() => setComposer(null)}
          onSent={onSent}
          requestConfirm={setConfirm}
        />
      )}
      <ConfirmDialog state={confirm} close={() => setConfirm(null)} />
      <Toasts toasts={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}
