import { getLogger } from "../src/logger.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  logger: { error: vi.fn(), warn: vi.fn() }, config: vi.fn(), connectDb: vi.fn(), listen: vi.fn(),
  workerStart: vi.fn(), workerStop: vi.fn(async () => true),
  close: vi.fn((done: () => void) => done()), disconnect: vi.fn(),
}));
vi.mock("../src/logger.js", async original => ({ ...await original<typeof import("../src/logger.js")>(), getLogger: () => mocks.logger }));
vi.mock("dotenv", () => ({ default: { config: mocks.config } }));
vi.mock("mongoose", () => ({ default: { disconnect: mocks.disconnect } }));
vi.mock("../src/db.js", () => ({ connectDb: mocks.connectDb }));
vi.mock("../src/app.js", () => ({ buildApp: () => ({ listen: mocks.listen }) }));
vi.mock("../src/jobs/queue.js", () => ({ Worker: class { start = mocks.workerStart; stop = mocks.workerStop; } }));
vi.mock("../src/enrichment/handler.js", () => ({ enrichContent: vi.fn(), reconcileEnrichment: vi.fn() }));
vi.mock("../src/modules/search/embeddings.js", () => ({ embedContent: vi.fn(), embedLibrary: vi.fn(), purgeEmbeddings: vi.fn() }));
vi.mock("../src/utils/assets.js", () => ({ retryAssetDeletion: vi.fn() }));
vi.mock("../src/modules/account/deletion.js", () => ({ deleteAccount: vi.fn() }));
vi.mock("../src/jobs/enrichmentSweep.js", () => ({ sweepEnrichment: vi.fn(), ensureEnrichmentSweep: vi.fn(async () => {}) }));

let signalListeners: Map<string, NodeJS.SignalsListener[]>;
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.connectDb.mockResolvedValue(undefined);
  mocks.listen.mockReturnValue({ close: mocks.close });
  signalListeners = new Map(["SIGINT", "SIGTERM"].map((signal) => [signal, process.listeners(signal)]));
});
afterEach(() => {
  for (const [signal, before] of signalListeners) {
    for (const listener of process.listeners(signal)) {
      if (!before.includes(listener)) process.removeListener(signal, listener);
    }
  }
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("O02 startup ordering", () => {
  it("starts an enabled worker and waits for its bounded drain before disconnecting", async () => {
    vi.stubEnv("WORKER_ENABLED", "true");
    let finish!: (result: boolean) => void;
    mocks.workerStop.mockImplementationOnce(() => new Promise<boolean>(resolve => { finish = resolve; }));
    const { startServer } = await import("../src/server.js"); await startServer();
    expect(mocks.workerStart).toHaveBeenCalledOnce();
    const handler = process.listeners("SIGTERM").find(listener => !signalListeners.get("SIGTERM")!.includes(listener))!;
    handler("SIGTERM");
    expect(mocks.workerStop).toHaveBeenCalledOnce(); expect(mocks.disconnect).not.toHaveBeenCalled();
    finish(false); await vi.waitFor(() => expect(mocks.disconnect).toHaveBeenCalledOnce());
    expect(mocks.logger.warn).toHaveBeenCalledOnce();
  });
  it("prints config key names and rules without printing supplied values", async () => {
    vi.stubEnv("JWT_SECRET_USER", "synthetic-short");
    vi.stubEnv("PUBLIC_APP_URL", "synthetic-invalid-url");
    const output = vi.spyOn(getLogger(), "error").mockImplementation(() => {});
    const { startServer, reportStartupFailure } = await import("../src/server.js");
    try { await startServer(); } catch (error) { reportStartupFailure(error); }
    const printed = output.mock.calls.flat().join("\n");
    expect(printed).toContain("config");
    expect(printed).toContain("JWT_SECRET_USER: too short");
    expect(printed).toContain("PUBLIC_APP_URL: invalid URL");
    expect(printed.includes("synthetic-short")).toBe(false);
    expect(printed.includes("synthetic-invalid-url")).toBe(false);
  });

  it("redacts DB URI credentials and prints the database name", async () => {
    vi.stubEnv("MONGODB_URI", "mongodb://synthetic-user:synthetic-password@localhost/archive_dev");
    mocks.connectDb.mockRejectedValue(new Error("Cannot connect to mongodb://synthetic-user:synthetic-password@localhost/archive_dev"));
    const output = vi.spyOn(getLogger(), "error").mockImplementation(() => {});
    const { startServer, reportStartupFailure } = await import("../src/server.js");
    try { await startServer(); } catch (error) { reportStartupFailure(error); }
    const printed = output.mock.calls.flat().join("\n");
    expect(printed).toContain("database");
    expect(printed).toContain("archive_dev");
    expect(printed).toContain("Error: Cannot connect");
    expect(printed.includes("synthetic-user")).toBe(false);
    expect(printed.includes("synthetic-password")).toBe(false);
  });

  it.each(["production", "development"])("prints general error stacks only outside production (%s)", async (mode) => {
    vi.stubEnv("NODE_ENV", mode);
    const output = vi.spyOn(getLogger(), "error").mockImplementation(() => {});
    const { reportStartupFailure } = await import("../src/server.js");
    const error = new TypeError("Synthetic startup failure");
    error.stack = "TypeError: Synthetic startup failure\n    at synthetic-frame";
    reportStartupFailure(error);
    const printed = output.mock.calls.flat().join("\n");
    expect(printed).toContain("TypeError: Synthetic startup failure");
    expect(printed.includes("synthetic-frame")).toBe(mode !== "production");
  });
  it("loads dotenv once and waits for DB readiness before listening", async () => {
    let connected!: () => void;
    mocks.connectDb.mockReturnValue(new Promise<void>((resolve) => { connected = resolve; }));
    const { startServer } = await import("../src/server.js");
    const pending = startServer();
    await vi.waitFor(() => expect(mocks.connectDb).toHaveBeenCalledOnce());
    expect(mocks.config).toHaveBeenCalledOnce();
    expect(mocks.listen).not.toHaveBeenCalled();
    connected();
    await pending;
    expect(mocks.listen).toHaveBeenCalledWith(8000);
  });

  it.each([["", 1], ["synthetic-gemini-key", 0]])("starts and listens with the Gemini key %j, logging %i warnings", async (key, warnings) => {
    vi.stubEnv("GEMINI_API_KEY", key);
    const { startServer } = await import("../src/server.js");
    await startServer();
    expect(mocks.listen).toHaveBeenCalledOnce();
    expect(mocks.logger.warn).toHaveBeenCalledTimes(warnings);
    if (key) return;
    expect(mocks.logger.warn.mock.calls[0]![1]).toContain("GEMINI_API_KEY is not set");
  });

  it("does not listen when DB connection fails", async () => {
    mocks.connectDb.mockRejectedValue(new Error("Synthetic connection failure"));
    const { startServer } = await import("../src/server.js");
    await expect(startServer()).rejects.toThrow("Synthetic connection failure");
    expect(mocks.listen).not.toHaveBeenCalled();
  });

  it("does not connect or listen without a JWT secret", async () => {
    vi.stubEnv("JWT_SECRET_USER", "");
    const { startServer } = await import("../src/server.js");
    await expect(startServer()).rejects.toThrow(/JWT_SECRET/);
    expect(mocks.connectDb).not.toHaveBeenCalled();
    expect(mocks.listen).not.toHaveBeenCalled();
  });

  it.each(["SIGINT", "SIGTERM"])("closes HTTP and DB connections on %s", async (signal) => {
    const { startServer } = await import("../src/server.js");
    await startServer();
    const handler = process.listeners(signal).find((listener) =>
      !signalListeners.get(signal)!.includes(listener));
    expect(handler).toBeDefined();
    handler!(signal as NodeJS.Signals);
    expect(mocks.close).toHaveBeenCalledOnce();
    expect(mocks.disconnect).toHaveBeenCalledOnce();
  });
});
