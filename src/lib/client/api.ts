import type { SendResult } from "@/lib/mail/types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

function handle(status: number, data: { error?: string; code?: string } | null): never {
  if (status === 401 && data?.code === "session") window.location.href = "/login";
  throw new ApiError(status, data?.error ?? "Request failed. Please try again.", data?.code);
}

async function parse<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as (T & { error?: string; code?: string }) | null;
  if (!res.ok) handle(res.status, data);
  return data as T;
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  try {
    return await parse<T>(await fetch(url, { signal, cache: "no-store" }));
  } catch (e) {
    if (e instanceof ApiError || (e instanceof DOMException && e.name === "AbortError")) throw e;
    throw new ApiError(0, "Network error. Check your connection and try again.");
  }
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  try {
    return await parse<T>(
      await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    );
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, "Network error. Check your connection and try again.");
  }
}

/** XHR rather than fetch so large attachments can report upload progress. */
export function sendMessage(payload: unknown, files: File[], onProgress: (fraction: number) => void): Promise<SendResult> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("payload", JSON.stringify(payload));
    for (const f of files) form.append("attachments", f, f.name);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/mail/send");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onerror = () => reject(new ApiError(0, "Network error. Nothing was confirmed as sent; you can retry safely."));
    xhr.ontimeout = xhr.onerror;
    xhr.onload = () => {
      let data: (SendResult & { error?: string; code?: string }) | null = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data) return resolve(data);
      try {
        handle(xhr.status, data);
      } catch (e) {
        reject(e);
      }
    };
    xhr.send(form);
  });
}
