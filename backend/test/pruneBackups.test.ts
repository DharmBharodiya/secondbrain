import { afterEach, beforeEach, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse, resolve } from "node:path";

const shell = ["pwsh", "powershell"].find(name => spawnSync(name, ["-NoProfile", "-Command", "exit 0"]).status === 0);
const script = resolve("../scripts/prune-backups.ps1");
const ago = (days: number) => new Date(Date.now() - days * 86400000);
let base: string, root: string;
beforeEach(() => { base = mkdtempSync(join(tmpdir(), "archive-prune-")); root = join(base, "backups"); mkdirSync(root); });
afterEach(() => { rmSync(base, { recursive: true, force: true }); });
function backup(name: string, days: number, folderDays = days) {
  mkdirSync(join(root, name, "db"), { recursive: true });
  const file = join(root, name, "db", "users.bson"); writeFileSync(file, "x"); utimesSync(file, ago(days), ago(days));
  utimesSync(join(root, name), ago(folderDays), ago(folderDays));
}
// Always passes a path, so that a test can never reach the real backups.
function run(path: string, ...args: string[]) {
  const result = spawnSync(shell!, ["-NoProfile", "-NonInteractive", ...(process.platform === "win32" ? ["-ExecutionPolicy", "Bypass"] : []), "-File", script, "-Path", path, ...args], { encoding: "utf8" });
  return { code: result.status, text: result.stdout + result.stderr };
}
const left = (...names: string[]) => names.filter(name => existsSync(join(root, name)));

it.skipIf(!shell)("lists folders older than 30 days without deleting, and deletes only those with -Confirm", { timeout: 60000 }, () => {
  backup("old [1]", 31); backup("touched", 40, 0); backup("recent", 29); backup("recent-files", 1, 90);
  mkdirSync(join(base, "elsewhere")); writeFileSync(join(base, "elsewhere", "keep.txt"), "x");
  symlinkSync(join(base, "elsewhere"), join(root, "link"), "junction");
  writeFileSync(join(root, "loose.gz"), "x"); utimesSync(join(root, "loose.gz"), ago(50), ago(50));
  const all = ["old [1]", "touched", "recent", "recent-files", "link", "loose.gz"];

  const listed = run(root);
  expect(listed.code, listed.text).toBe(0);
  expect(listed.text).toContain("2 of 4 backup folders"); expect(listed.text.match(/^Old: .*$/gm)).toHaveLength(2);
  expect(listed.text).toContain("old [1]"); expect(listed.text).toContain("touched"); expect(listed.text).toContain("Nothing was deleted");
  expect(listed.text).toContain("1 old files"); expect(left(...all)).toEqual(all);

  const deleted = run(root, "-Confirm");
  expect(deleted.code, deleted.text).toBe(0); expect(deleted.text.match(/^Deleted: .*$/gm)).toHaveLength(2);
  expect(left(...all)).toEqual(["recent", "recent-files", "link", "loose.gz"]);
  expect(existsSync(join(base, "elsewhere", "keep.txt"))).toBe(true);
});
it.skipIf(!shell)("skips an old folder that contains a link, and leaves the link's target alone", { timeout: 60000 }, () => {
  backup("linked", 40);
  mkdirSync(join(base, "elsewhere")); writeFileSync(join(base, "elsewhere", "keep.txt"), "x"); utimesSync(join(base, "elsewhere", "keep.txt"), ago(99), ago(99));
  symlinkSync(join(base, "elsewhere"), join(root, "linked", "inner"), "junction");
  expect(run(root, "-Confirm")).toMatchObject({ code: 1, text: expect.stringContaining("Skipped, contains a link") });
  expect(existsSync(join(root, "linked", "db", "users.bson"))).toBe(true); expect(existsSync(join(base, "elsewhere", "keep.txt"))).toBe(true);
});
it.skipIf(!shell)("refuses a missing folder and a drive root", { timeout: 60000 }, () => {
  expect(run(join(base, "missing"))).toMatchObject({ code: 1, text: expect.stringContaining("not found") });
  // Without -Confirm, so that nothing could be deleted even if the check failed.
  expect(run(parse(base).root)).toMatchObject({ code: 1, text: expect.stringContaining("drive root") });
});
