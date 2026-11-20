import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("logs out, clears cached data and redirects on 401", async () => {
  const { authFetch, configureUnauthorized } = await import("../src/services/authFetch");
  const actions: string[] = [];
  const cleanup = configureUnauthorized({
    logOut: () => { actions.push("logout"); },
    clear: () => { actions.push("clear"); },
    navigate: () => { actions.push("login"); },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
  await expect(authFetch("/private")).rejects.toThrow("Session expired");
  expect(actions).toEqual(["logout", "clear", "login"]);
  cleanup();
});

it("sends Bearer authorization and leaves successful requests alone", async () => {
  const { authFetch, configureUnauthorized } = await import("../src/services/authFetch");
  const unauthorized = vi.fn();
  const cleanup = configureUnauthorized({ logOut: unauthorized, clear: unauthorized, navigate: unauthorized });
  const fetch = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  await authFetch("/private", { headers: { Authorization: "synthetic-token" } });
  expect(new Headers(fetch.mock.calls[0][1].headers).get("Authorization")).toBe("Bearer synthetic-token");
  expect(unauthorized).not.toHaveBeenCalled();
  cleanup();
});
