"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { sendMessage } from "@/lib/client/api";
import { EMAIL_RE, formatBytes } from "@/lib/client/format";
import type { Limits, SendResult } from "@/lib/mail/types";
import Icon, { type IconName } from "./Icon";
import type { ConfirmState } from "./ui";

export interface ComposerInit {
  mode: "new" | "reply" | "replyAll" | "forward";
  to: string[];
  cc: string[];
  subject: string;
  html: string;
  inReplyTo?: string;
  references: string[];
  replyTo?: { folder: string; uid: number };
  forwardOf?: { folder: string; uid: number };
  forwardAttachments: number;
}

const BLOCKED_EXT = /\.(exe|scr|bat|cmd|com|pif|vbs|vbe|js|jse|wsf|wsh|msi|msp|jar|ps1|lnk|hta|cpl|reg|dll)$/i;

function RecipientField({
  id, label, values, onChange, autoFocus,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  autoFocus?: boolean;
}) {
  const [draft, setDraft] = useState("");

  const commit = (text: string) => {
    const parts = text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const existing = new Set(values.map((v) => v.toLowerCase()));
    const add = parts.filter((p) => !existing.has(p.toLowerCase()) && existing.add(p.toLowerCase()));
    if (add.length) onChange([...values, ...add]);
    setDraft("");
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";" || e.key === " ") {
      if (draft.trim()) {
        e.preventDefault();
        commit(draft);
      }
    } else if (e.key === "Backspace" && !draft && values.length) {
      onChange(values.slice(0, -1));
    }
  };

  return (
    <div className="flex items-start gap-2 border-b border-slate-200 px-4 py-1.5">
      <label htmlFor={id} className="w-10 shrink-0 pt-1.5 text-sm text-slate-500">{label}</label>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {values.map((v) => {
          const ok = EMAIL_RE.test(v);
          return (
            <span
              key={v}
              className={`flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs ${ok ? "bg-brand-100 text-brand-900" : "bg-red-100 text-red-800"}`}
              title={ok ? v : "This doesn’t look like an email address"}
            >
              {v}
              <button type="button" onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${v}`}>
                <Icon name="x" className="h-3 w-3" />
              </button>
            </span>
          );
        })}
        <input
          id={id}
          value={draft}
          autoFocus={autoFocus}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => commit(draft)}
          onPaste={(e) => {
            const t = e.clipboardData.getData("text/plain");
            if (/[\s,;]/.test(t.trim())) {
              e.preventDefault();
              commit(t);
            }
          }}
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          className="min-w-[8rem] flex-1 border-0 bg-transparent py-1.5 text-sm focus:outline-none focus:ring-0"
        />
      </div>
    </div>
  );
}

function ToolbarButton({ icon, label, onRun }: { icon: IconName; label: string; onRun: () => void }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onMouseDown={(e) => e.preventDefault()} // keep the editor's selection
      onClick={onRun}
      className="rounded p-1.5 text-slate-600 hover:bg-slate-100"
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}

export default function Composer({
  init, from, limits, onClose, onSent, requestConfirm,
}: {
  init: ComposerInit;
  from: string;
  limits: Limits | null;
  onClose: () => void;
  onSent: (r: SendResult) => void;
  requestConfirm: (c: ConfirmState) => void;
}) {
  const editor = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const clientId = useRef(crypto.randomUUID()); // same id on retry: the server will not mail twice
  const [to, setTo] = useState(init.to);
  const [cc, setCc] = useState(init.cc);
  const [bcc, setBcc] = useState<string[]>([]);
  const [showCc, setShowCc] = useState(init.cc.length > 0);
  const [showBcc, setShowBcc] = useState(false);
  const [subject, setSubject] = useState(init.subject);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const maxRecipients = limits?.maxRecipients ?? 100;
  const maxFile = limits?.maxAttachmentBytes ?? 25 * 1024 * 1024;
  const maxTotal = limits?.maxTotalBytes ?? 25 * 1024 * 1024;
  const recipientCount = to.length + cc.length + bcc.length;
  const filesTotal = files.reduce((n, f) => n + f.size, 0);

  useEffect(() => {
    const el = editor.current;
    if (!el) return;
    el.innerHTML = init.html;
    el.focus();
    const r = document.createRange();
    r.setStart(el, 0);
    r.collapse(true);
    const s = window.getSelection();
    s?.removeAllRanges();
    s?.addRange(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = (cmd: string, value?: string) => {
    editor.current?.focus();
    document.execCommand(cmd, false, value);
  };

  const addLink = () => {
    const url = window.prompt("Link address (https://…)");
    if (!url) return;
    if (!/^(https?:\/\/|mailto:)/i.test(url.trim())) {
      setError("Links must start with https://, http:// or mailto:");
      return;
    }
    run("createLink", url.trim());
  };

  const addFiles = (picked: FileList | null) => {
    if (!picked) return;
    const next = [...files];
    let total = filesTotal;
    for (const f of Array.from(picked)) {
      if (BLOCKED_EXT.test(f.name)) return setError(`“${f.name}” is a file type that cannot be sent.`);
      if (f.size > maxFile) return setError(`“${f.name}” is larger than ${formatBytes(maxFile)}.`);
      if (total + f.size > maxTotal) return setError(`Attachments can total at most ${formatBytes(maxTotal)} per message.`);
      total += f.size;
      next.push(f);
    }
    setError(null);
    setFiles(next);
  };

  const isDirty = () =>
    to.length + cc.length + bcc.length > 0 ||
    subject.trim() !== init.subject.trim() ||
    files.length > 0 ||
    (editor.current?.innerHTML ?? "") !== init.html;

  const close = () => {
    if (sending) return;
    if (!isDirty()) return onClose();
    requestConfirm({
      title: "Discard this message?",
      body: "What you’ve written will be lost.",
      confirmLabel: "Discard",
      danger: true,
      onConfirm: onClose,
    });
  };

  const doSend = async () => {
    setSending(true);
    setError(null);
    setProgress(0);
    try {
      const result = await sendMessage(
        {
          clientId: clientId.current,
          to, cc, bcc,
          subject,
          html: editor.current?.innerHTML ?? "",
          inReplyTo: init.inReplyTo,
          references: init.references,
          replyTo: init.replyTo,
          forwardOf: init.forwardOf,
        },
        files,
        setProgress,
      );
      onSent(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send the message.");
      setSending(false);
    }
  };

  const trySend = () => {
    if (sending) return;
    const all = [...to, ...cc, ...bcc];
    if (!all.length) return setError("Add at least one recipient.");
    const bad = all.find((a) => !EMAIL_RE.test(a));
    if (bad) return setError(`“${bad}” is not a valid email address.`);
    if (all.length > maxRecipients) return setError(`A message can have at most ${maxRecipients} recipients (To, Cc and Bcc together).`);
    if (limits && limits.sendsUsed >= limits.sendsLimit) return setError("You have reached today’s sending limit. Try again later.");
    if (!subject.trim()) {
      return requestConfirm({
        title: "Send without a subject?",
        body: "This message has no subject line.",
        confirmLabel: "Send anyway",
        onConfirm: () => void doSend(),
      });
    }
    void doSend();
  };

  const title = init.mode === "new" ? "New message" : init.mode === "forward" ? "Forward" : "Reply";

  return (
    <div
      role="dialog"
      aria-label={title}
      className="fixed inset-0 z-50 flex flex-col bg-white shadow-2xl md:inset-auto md:bottom-0 md:right-6 md:h-[min(85vh,680px)] md:w-[680px] md:rounded-t-xl md:border md:border-slate-300"
    >
      <div className="flex items-center justify-between rounded-t-xl bg-brand-900 px-4 py-2.5 text-white">
        <h2 className="text-sm font-semibold">{title}</h2>
        <button onClick={close} aria-label="Close composer" className="rounded p-1 hover:bg-white/10">
          <Icon name="x" className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 text-sm">
          <span className="w-10 text-slate-500">From</span>
          <span className="flex-1 truncate text-slate-800">{from}</span>
          {!showCc && <button type="button" onClick={() => setShowCc(true)} className="text-xs font-medium text-brand-700 hover:underline">Cc</button>}
          {!showBcc && <button type="button" onClick={() => setShowBcc(true)} className="text-xs font-medium text-brand-700 hover:underline">Bcc</button>}
        </div>
        <RecipientField id="to" label="To" values={to} onChange={setTo} autoFocus={init.mode === "new"} />
        {showCc && <RecipientField id="cc" label="Cc" values={cc} onChange={setCc} />}
        {showBcc && <RecipientField id="bcc" label="Bcc" values={bcc} onChange={setBcc} />}
        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-1.5">
          <label htmlFor="subject" className="w-10 shrink-0 text-sm text-slate-500">Subject</label>
          <input
            id="subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={998}
            className="flex-1 border-0 bg-transparent py-1.5 text-sm focus:outline-none focus:ring-0"
          />
        </div>

        <div className="flex items-center gap-0.5 border-b border-slate-100 px-3 py-1" role="toolbar" aria-label="Formatting">
          <ToolbarButton icon="bold" label="Bold" onRun={() => run("bold")} />
          <ToolbarButton icon="italic" label="Italic" onRun={() => run("italic")} />
          <ToolbarButton icon="underline" label="Underline" onRun={() => run("underline")} />
          <ToolbarButton icon="list" label="Bulleted list" onRun={() => run("insertUnorderedList")} />
          <ToolbarButton icon="link" label="Insert link" onRun={addLink} />
        </div>

        <div
          ref={editor}
          contentEditable={!sending}
          suppressContentEditableWarning
          role="textbox"
          aria-multiline="true"
          aria-label="Message body"
          onPaste={(e) => {
            e.preventDefault(); // plain text only: keeps pasted web/Word markup out of the message
            document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
          }}
          className="min-h-[220px] px-4 py-3 text-sm leading-relaxed text-slate-900 focus:outline-none [&_a]:text-brand-700 [&_a]:underline [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-slate-300 [&_blockquote]:pl-3 [&_blockquote]:text-slate-600 [&_ul]:list-disc [&_ul]:pl-5"
        />

        {(files.length > 0 || init.forwardAttachments > 0) && (
          <div className="space-y-2 border-t border-slate-100 px-4 py-3">
            {init.forwardAttachments > 0 && (
              <p className="text-xs text-slate-600">
                The original message’s {init.forwardAttachments} attachment{init.forwardAttachments === 1 ? "" : "s"} will be included.
              </p>
            )}
            <ul className="flex flex-wrap gap-2">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700">
                  <Icon name="clip" className="h-3.5 w-3.5 text-slate-500" />
                  <span className="max-w-[12rem] truncate">{f.name}</span>
                  <span className="text-slate-500">{formatBytes(f.size)}</span>
                  <button type="button" disabled={sending} onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>
                    <Icon name="x" className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="border-t border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">{error}</div>
      )}
      {sending && (
        <div className="h-1 bg-slate-100" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-brand-600 transition-all" style={{ width: `${Math.max(8, progress * 100)}%` }} />
        </div>
      )}

      <div className="flex items-center gap-3 border-t border-slate-200 px-4 py-3">
        <button
          onClick={trySend}
          disabled={sending}
          className="flex items-center gap-2 rounded-lg bg-brand-800 px-5 py-2 text-sm font-semibold text-white hover:bg-brand-900 disabled:opacity-60"
        >
          {sending && (
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" opacity="0.25" />
              <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
          )}
          {sending ? (progress < 1 && files.length ? `Uploading ${Math.round(progress * 100)}%` : "Sending…") : "Send"}
        </button>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={sending}
          title="Attach files"
          aria-label="Attach files"
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50"
        >
          <Icon name="clip" className="h-[18px] w-[18px]" />
        </button>
        <span className="flex-1 text-right text-xs text-slate-500">
          {recipientCount > 0 && <span className={recipientCount > maxRecipients ? "font-semibold text-red-700" : ""}>{recipientCount}/{maxRecipients} recipients</span>}
          {limits && limits.sendsUsed >= limits.sendsLimit * 0.8 && (
            <span className="ml-3 text-amber-700">{Math.max(0, limits.sendsLimit - limits.sendsUsed)} sends left today</span>
          )}
        </span>
        <button onClick={close} disabled={sending} className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-50" title="Discard" aria-label="Discard">
          <Icon name="trash" className="h-[18px] w-[18px]" />
        </button>
      </div>
    </div>
  );
}
