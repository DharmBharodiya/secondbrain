// @vitest-environment node
import { afterAll, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { resolve, join, sep } from "node:path";
mkdirSync(".cache", { recursive: true });
const output = mkdtempSync(resolve(".cache/production-build-"));
afterAll(() => {
  if (!output.startsWith(resolve(".cache") + sep)) throw new Error("Unexpected build cleanup path");
  rmSync(output, { recursive: true, force: true });
});
function build(apiUrl: string) {
  return spawnSync(process.execPath, [resolve("node_modules/vite/bin/vite.js"), "build", "--mode", "production", "--outDir", output], {
    cwd: process.cwd(), encoding: "utf8", timeout: 60_000,
    env: { ...process.env, NODE_ENV: "production", VITE_API_URL: apiUrl }, windowsHide: true,
  });
}
it("rejects a production build with no VITE_API_URL", () => {
  const result = build("");
  expect(result.status).not.toBe(0);
  expect(result.stdout + result.stderr).toContain("VITE_API_URL is required");
}, 70_000);
it("builds production assets with an explicitly configured API URL", () => {
  const result = build("https://api.example.invalid/api/v1");
  expect(result.status, result.stderr).toBe(0);
  expect(existsSync(join(output, "index.html"))).toBe(true);
  // The palette and its library load on first use, so no other chunk may contain or statically import them.
  const chunks = readdirSync(join(output, "assets")).filter(name => name.endsWith(".js"));
  const code = (name: string) => readFileSync(join(output, "assets", name), "utf8");
  const palette = chunks.filter(name => code(name).includes("cmdk-input"));
  expect(palette).toEqual([expect.stringMatching(/^CommandPalette-/)]);
  for (const name of chunks) expect(code(name)).not.toMatch(new RegExp(`(from|import)\\s*["']\\./${palette[0]!.replaceAll(".", "\\.")}`));
  expect(readFileSync(join(output, "index.html"), "utf8")).not.toContain(palette[0]);
}, 70_000);
