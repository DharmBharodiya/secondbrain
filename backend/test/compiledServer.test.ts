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
  expect(result).toMatchObject({ health: 200, ready: 200, invalidJson: 400, missingRoute: 404, exitCode: 0 });
  expect(result.jsonLogRecords).toBeGreaterThanOrEqual(4);
}, 90_000);
