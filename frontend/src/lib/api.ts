const configuredApiBase = import.meta.env.VITE_API_BASE_URL;
export const API_BASE_URL = (configuredApiBase === undefined || configuredApiBase === ""
  ? "http://localhost:8000/api/v1"
  : configuredApiBase
).replace(/\/$/, "");

const configuredWsBase = import.meta.env.VITE_WS_BASE_URL;
export const WS_BASE_URL = (
  configuredWsBase === undefined
    ? "ws://localhost:8000"
    : configuredWsBase === ""
      ? `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`
      : configuredWsBase
).replace(/\/$/, "");

import { getAuthToken, setAuthToken } from "@/lib/authToken";

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;

  constructor(message: string, status: number, code: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCookie("csrftoken");
  if (existing) return existing;
  try {
    const response = await fetch(`${API_BASE_URL}/auth/csrf/`, { credentials: "include" });
    if (response.ok) {
      const data = (await response.json()) as { csrfToken?: string };
      return data.csrfToken ?? readCookie("csrftoken");
    }
  } catch {
    // Fall through: the actual request will surface the network error.
  }
  return readCookie("csrftoken");
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  formData?: FormData;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

// Endpoints that must never carry a stale Authorization header (login/token
// recovery/registration). `/auth/me/` and `/auth/logout/` DO use the token.
const TOKEN_EXEMPT_PREFIXES = [
  "/auth/login/",
  "/auth/register/",
  "/auth/verify-email/",
  "/auth/resend-verification/",
  "/auth/forgot-password/",
  "/auth/reset-password/",
  "/auth/csrf/",
];

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json", ...(options.headers ?? {}) };
  let body: BodyInit | undefined;

  const token = getAuthToken();
  const tokenAllowed = Boolean(token) && !TOKEN_EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix));
  if (tokenAllowed && token) {
    headers.Authorization = `Token ${token}`;
  }

  if (options.formData) {
    body = options.formData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }

  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrf = await ensureCsrfToken();
    if (csrf) headers["X-CSRFToken"] = csrf;
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: "include",
      headers,
      body,
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Unable to reach the auction server. Check your connection and try again.", 0, "NETWORK_ERROR");
  }

  if (response.status === 204) return undefined as T;

  let data: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    if (response.status === 401 && tokenAllowed) setAuthToken(null);
    const payload = (data ?? {}) as { detail?: string; code?: string; errors?: Record<string, unknown> };
    const fallback =
      response.status === 403
        ? "You do not have permission to perform this action."
        : response.status === 401
          ? "Please sign in to continue."
          : response.status >= 500
            ? "The server encountered an error. Please try again shortly."
            : "Request failed. Please try again.";
    throw new ApiError(
      payload.detail ?? fallback,
      response.status,
      payload.code ?? `HTTP_${response.status}`,
      payload.errors ?? {},
    );
  }

  return data as T;
}

export const api = {
  get: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) => apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method">) =>
    apiRequest<T>(path, { ...options, method: "POST", body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method">) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body }),
  put: <T>(path: string, body?: unknown, options?: Omit<RequestOptions, "method">) =>
    apiRequest<T>(path, { ...options, method: "PUT", body }),
  delete: <T>(path: string, options?: Omit<RequestOptions, "method" | "body">) =>
    apiRequest<T>(path, { ...options, method: "DELETE" }),
};

export function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    search.set(key, String(value));
  });
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}
