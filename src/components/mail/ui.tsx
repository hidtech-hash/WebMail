"use client";

import { useEffect, useRef } from "react";
import Icon from "./Icon";

export interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  text: string;
}

export function Toasts({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: number) => void }) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex max-w-md items-start gap-3 rounded-lg px-4 py-3 text-sm shadow-lg ${
            t.kind === "error" ? "bg-red-700 text-white" : t.kind === "success" ? "bg-brand-900 text-white" : "bg-slate-800 text-white"
          }`}
        >
          <span className="flex-1">{t.text}</span>
          <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="opacity-80 hover:opacity-100">
            <Icon name="x" className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export interface ConfirmState {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({ state, close }: { state: ConfirmState | null; close: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!state) return;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state, close]);
  if (!state) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4" onClick={close}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="confirm-title" className="text-base font-semibold text-slate-900">{state.title}</h2>
        <p className="mt-2 text-sm text-slate-600">{state.body}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={close} className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Cancel
          </button>
          <button
            ref={ref}
            onClick={() => {
              close();
              state.onConfirm();
            }}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold text-white ${state.danger ? "bg-red-700 hover:bg-red-800" : "bg-brand-800 hover:bg-brand-900"}`}
          >
            {state.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Avatar({ text, className = "h-9 w-9 text-xs" }: { text: string; className?: string }) {
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-full bg-brand-100 font-semibold text-brand-800 ${className}`}>
      {text}
    </span>
  );
}

export function IconButton({
  icon, label, onClick, disabled, className = "",
}: {
  icon: Parameters<typeof Icon>[0]["name"];
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
}) {
  const cls = `inline-flex items-center justify-center rounded-lg p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 disabled:hover:bg-transparent ${className}`;
  return (
    <button onClick={onClick} disabled={disabled} title={label} aria-label={label} className={cls} type="button">
      <Icon name={icon} className="h-[18px] w-[18px]" />
    </button>
  );
}
