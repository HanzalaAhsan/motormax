import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "@/lib/api";
import { getAuthToken, setAuthToken } from "@/lib/authToken";

function jsonResponse(data: unknown, status = 200): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(data),
  } as unknown as Response;
}

describe("api client token fallback", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    window.localStorage.clear();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/csrf/")) return jsonResponse({ csrfToken: "csrf-test" });
      return jsonResponse({ ok: true });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.localStorage.clear();
  });

  it("sends Authorization: Token on API requests when a token is stored", async () => {
    setAuthToken("tok-123");
    await api.get("/auth/me/");

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/auth/me/");
    expect((init.headers as Record<string, string>).Authorization).toBe("Token tok-123");
  });

  it("does not send the token to the login endpoint (so a stale token cannot block login)", async () => {
    setAuthToken("stale-token");
    await api.post("/auth/login/", { email: "a@example.com", password: "Passw0rd!" });

    const loginCall = fetchMock.mock.calls.find(([url]) => String(url).includes("/auth/login/"));
    expect(loginCall).toBeDefined();
    const headers = loginCall![1].headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it("clears a rejected token on 401 so the next request is anonymous", async () => {
    setAuthToken("expired-token");
    fetchMock.mockImplementationOnce(async () => jsonResponse({ detail: "Invalid token", code: "INVALID_TOKEN" }, 401));

    await expect(api.get("/auth/me/")).rejects.toThrow();
    expect(getAuthToken()).toBeNull();
  });

  it("sends the token on logout so mobile clients can revoke it", async () => {
    setAuthToken("tok-logout");
    await api.post("/auth/logout/");

    const logoutCall = fetchMock.mock.calls.find(([url]) => String(url).includes("/auth/logout/"));
    expect(logoutCall).toBeDefined();
    expect((logoutCall![1].headers as Record<string, string>).Authorization).toBe("Token tok-logout");
  });
});
