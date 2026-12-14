"use client";
import { toast } from "sonner";

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Calls the HIVE app API (cookie-authenticated). Shows a toast on failure unless quiet. */
export async function api<T = unknown>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown, opts: { quiet?: boolean } = {}): Promise<T> {
  const init: RequestInit = { method, headers: {} };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["content-type"] = "application/json";
  }
  const res = await fetch(`/api/app${path}`, init);
  const json = (await res.json().catch(() => ({}))) as { data?: T; error?: { code: string; message: string } };
  if (!res.ok) {
    const err = new ApiError(json.error?.code ?? "error", json.error?.message ?? `Request failed (${res.status})`, res.status);
    if (!opts.quiet) toast.error(err.message);
    throw err;
  }
  return json.data as T;
}
