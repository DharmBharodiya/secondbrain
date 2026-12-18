import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn(async () => {}), config: vi.fn() }));
vi.mock("dotenv", () => ({ default: { config: mocks.config } }));
vi.mock("mongoose", () => ({ default: { connect: mocks.connect, disconnect: mocks.disconnect } }));
const originalArgs = process.argv;
const originalExit = process.exitCode;
afterEach(() => {
  process.argv = originalArgs;
  process.exitCode = originalExit;
  vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.resetModules();
});
it.each([{ flags: [] }, { flags: ["--confirm-db", "wrong"] }])("refuses unconfirmed CLI writes before connecting and prints only the target name (%j)", async ({ flags }) => {
  vi.stubEnv("MONGODB_URI", "mongodb://synthetic-user:synthetic-password@127.0.0.1/archive_security_test");
  process.argv = ["node", "migrate.ts", "up", ...flags];
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await import("../scripts/migrate.js");
  expect(mocks.connect).not.toHaveBeenCalled();
  const output = [...log.mock.calls, ...error.mock.calls].flat().join(" ");
  expect(output).toContain("Database: archive_security_test");
  expect(output).toContain("--confirm-db archive_security_test");
  expect(output).not.toContain("synthetic-user");
  expect(output).not.toContain("synthetic-password");
  expect(output).not.toContain("mongodb://");
  expect(process.exitCode).toBe(1);
});
