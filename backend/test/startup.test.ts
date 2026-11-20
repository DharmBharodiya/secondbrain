import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  config: vi.fn(), connectDb: vi.fn(), listen: vi.fn(),
  close: vi.fn((done: () => void) => done()), disconnect: vi.fn(),
}));
vi.mock("dotenv", () => ({ default: { config: mocks.config } }));
vi.mock("mongoose", () => ({ default: { disconnect: mocks.disconnect } }));
vi.mock("../src/db.js", () => ({ connectDb: mocks.connectDb }));
vi.mock("../src/app.js", () => ({ buildApp: () => ({ listen: mocks.listen }) }));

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
});

describe("O02 startup ordering", () => {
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
