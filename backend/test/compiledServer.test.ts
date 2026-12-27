import { expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { smokeStart } from "../scripts/smoke-start.js";

it("boots the compiled production entry, serves health/readiness and safe JSON errors, then exits cleanly", async () => {
  const build = spawnSync(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-b"], {
    cwd: process.cwd(), encoding: "utf8", windowsHide: true, timeout: 60_000,
  });
  expect(build.status, build.stderr).toBe(0);
  const result = await smokeStart();
  expect(result).toMatchObject({ health: 200, ready: 200, invalidJson: 400, missingRoute: 404, exitCode: 0, warnings: [] });
  expect(result.jsonLogRecords).toBeGreaterThanOrEqual(4);
}, 90_000);

it("starts without a Gemini key, warns once, searches by words and reports chat as unavailable", async () => {
  const result = await smokeStart({ geminiKey: false, probe: async base => {
    const send = async (path: string, token = "", body?: object) => {
      const response = await fetch(`${base}/api/v1${path}`, { method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", Authorization: token }, ...(body ? { body: JSON.stringify(body) } : {}) });
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    const account = { username: "no-key-user", password: "synthetic-password-1" };
    expect((await send("/signup", "", account)).status).toBeLessThan(300);
    const token = String((await send("/signin", "", account)).body.token);
    expect((await send("/content", token, { title: "Sourdough notes", type: "note" })).status).toBe(201);
    expect(await send("/content/search?q=sourdough", token)).toMatchObject({ status: 200, body: { mode: "lexical", searchResults: [{ title: "Sourdough notes" }] } });
    const message = "AI features are unavailable.";
    expect(await send("/chat-ai", token, { question: "sourdough" })).toEqual({ status: 503, body: { error: { code: "ai_unavailable", message }, message } });
    expect((await send("/chat-ai", token, { question: "" })).status).toBe(400);
  } });
  expect(result).toMatchObject({ health: 200, ready: 200, exitCode: 0 });
  expect(result.warnings).toEqual([expect.stringContaining("GEMINI_API_KEY is not set")]);
}, 90_000);
