import { afterEach, expect, it, vi } from "vitest";
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); localStorage.clear(); });
it("does not fall back to localhost outside development", async () => {
  const { request } = await import("../src/api/client");
  vi.stubEnv("DEV", false);
  vi.stubEnv("VITE_API_URL", "");
  const fetch = vi.fn().mockResolvedValue(new Response('{"ok":true}'));
  vi.stubGlobal("fetch", fetch);
  await expect(request("/user")).rejects.toMatchObject({ code: "configuration" });
  expect(fetch).not.toHaveBeenCalled();
});
it("uses the configured base URL, Bearer token and AbortSignal", async () => {
  const { request } = await import("../src/api/client");
  vi.stubEnv("VITE_API_URL", "https://api.example/api/v1/");
  const fetch = vi.fn().mockResolvedValue(new Response('{"ok":true}'));
  vi.stubGlobal("fetch", fetch);
  const controller = new AbortController();
  expect(await request("/user", { token: "synthetic", signal: controller.signal })).toEqual({ ok: true });
  expect(fetch.mock.calls[0][0]).toBe("https://api.example/api/v1/user");
  expect(new Headers(fetch.mock.calls[0][1].headers).get("Authorization")).toBe("Bearer synthetic");
  expect(fetch.mock.calls[0][1].signal).toBe(controller.signal);
});
it("throws typed backend envelope errors with fields", async () => {
  const { request, ApiError } = await import("../src/api/client");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
    error: { code: "validation", message: "Invalid input", fields: [{ path: ["title"] }] },
  }), { status: 400 })));
  const error = await request("/content").catch((error: unknown) => error);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status: 400, code: "validation", message: "Invalid input", fields: [{ path: ["title"] }] });
});
it("rejects non-JSON success bodies", async () => {
  const { request } = await import("../src/api/client");
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>oops</html>")));
  await expect(request("/content")).rejects.toMatchObject({ code: "invalid_response", status: 200 });
});
it("handles 401 once through the existing logout/cache/navigation actions", async () => {
  const { request, configureUnauthorized } = await import("../src/api/client");
  const actions: string[] = [];
  const cleanup = configureUnauthorized({ logOut: () => { actions.push("logout"); }, clear: () => { actions.push("clear"); }, navigate: () => { actions.push("login"); } });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('{"message":"Invalid token"}', { status: 401 })));
  await expect(request("/user")).rejects.toMatchObject({ status: 401 });
  expect(actions).toEqual(["logout", "clear", "login"]);
  cleanup();
});
it("preserves abort errors and wraps network failures", async () => {
  const { request } = await import("../src/api/client");
  const fetch = vi.fn().mockRejectedValueOnce(new DOMException("Aborted", "AbortError"))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"));
  vi.stubGlobal("fetch", fetch);
  await expect(request("/user")).rejects.toMatchObject({ name: "AbortError" });
  await expect(request("/user")).rejects.toMatchObject({ status: 0, code: "network_error" });
});
