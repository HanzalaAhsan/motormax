const TOKEN_KEY = "motormax_auth_token";

/**
 * Fallback API token (DRF TokenAuthentication) used in addition to the
 * HttpOnly session cookie. Mobile browsers can block the cross-site session
 * cookie between the web and API hosts; the token is sent as
 * `Authorization: Token <key>` and as `?token=` on the auction WebSocket so
 * authentication still works there.
 */
export function getAuthToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage unavailable (private mode restrictions) — cookie auth still applies.
  }
}
