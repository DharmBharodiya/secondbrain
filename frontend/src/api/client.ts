export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: unknown;
  constructor(status: number, code: string, message: string, fields?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

let onUnauthorized: (() => void) | undefined;
export function configureUnauthorized(actions: { logOut: () => void; clear: () => void; navigate: () => void }) {
  const handler = () => { actions.logOut(); actions.clear(); actions.navigate(); };
  onUnauthorized = handler;
  return () => { if (onUnauthorized === handler) onUnauthorized = undefined; };
}

type RequestOptions = RequestInit & { token?: string | null };
function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { token = localStorage.getItem("token"), ...init } = options;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token.replace(/^Bearer\s+/i, "")}`);
  if (typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const base = (import.meta.env.VITE_API_URL?.trim() || (import.meta.env.DEV ? "http://localhost:8000/api/v1" : "")).replace(/\/+$/, "");
  if (!base) throw new ApiError(0, "configuration", "VITE_API_URL is required outside development.");
  let response: Response;
  try {
    response = await fetch(base + "/" + path.replace(/^\/+/, ""), { ...init, headers });
  } catch (error) {
    if (record(error).name === "AbortError") throw error;
    throw new ApiError(0, "network_error", "Unable to connect. Please try again.");
  }
  if (response.status === 401) onUnauthorized?.();
  let body: unknown;
  try { body = JSON.parse(await response.text()); }
  catch (error) {
    if (record(error).name === "AbortError") throw error;
    throw new ApiError(response.status, "invalid_response", "The server returned an invalid response.");
  }
  if (!response.ok) {
    const payload = record(body);
    const error = record(payload.error);
    const message = typeof error.message === "string" ? error.message
      : typeof payload.message === "string" ? payload.message : "Request failed. Please try again.";
    throw new ApiError(response.status, typeof error.code === "string" ? error.code : "request_failed",
      message, error.fields ?? payload.errors);
  }
  return body as T;
}
