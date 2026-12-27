import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ connect: vi.fn(), disconnect: vi.fn(async () => {}), config: vi.fn() }));
vi.mock("dotenv", () => ({ default: { config: mocks.config } }));
vi.mock("mongoose", () => ({ default: { connect: mocks.connect, disconnect: mocks.disconnect,
  connection: { db: { databaseName: "archive_security_test", collection: () => ({ find: () => ({ toArray: async () => [] }) }) } },
} }));
const originalArgs = process.argv;
const originalExit = process.exitCode;

it("prints the database name exactly once for a successful CLI status command", async () => {
  vi.stubEnv("MONGODB_URI", "mongodb://127.0.0.1/archive_security_test");
  process.argv = ["node", "migrate.ts", "status"];
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  await import("../scripts/migrate.js");
  expect(log.mock.calls.flat().filter(line => line === "Database: archive_security_test")).toHaveLength(1);
});
afterEach(() => {
  process.argv = originalArgs;
  process.exitCode = originalExit;
  vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.clearAllMocks(); vi.resetModules();
});
it.each([{ flags: [] }, { flags: ["--confirm-db", "wrong"] }, { flags: ["--to", "010-hybrid-search"] }])("refuses unconfirmed CLI writes before connecting and prints only the target name (%j)", async ({ flags }) => {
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
it.each([["up", "010"], ["down", "010-hybrid-search"]])("refuses %s --to %s before connecting", async (action, to) => {
  vi.stubEnv("MONGODB_URI", "mongodb://127.0.0.1/archive_security_test");
  process.argv = ["node", "migrate.ts", action, "--to", to, "--confirm-db", "archive_security_test"];
  vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await import("../scripts/migrate.js");
  expect(mocks.connect).not.toHaveBeenCalled(); expect(process.exitCode).toBe(1);
  expect(error.mock.calls.flat().join(" ")).toContain("--to only applies to up");
});
