import { beforeEach, vi } from "vitest";

// Only local test HTTP (Supertest/compiled-entry smoke) may use a socket.
// Fetcher tests supply their own fetch/DNS fakes. No external request is allowed.
const localFetch = globalThis.fetch;
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => { throw new Error("External DNS is forbidden in tests"); }) }));
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input, options) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!["127.0.0.1", "[::1]"].includes(url.hostname)) throw new Error("External fetch is forbidden in tests");
    return localFetch(input, options);
  }));
});
// Synthetic configuration only. Tests must never load backend/.env.
Object.assign(process.env, {
  MONGOMS_RUNTIME_DOWNLOAD: "false",
  NODE_ENV: "test",
  WORKER_ENABLED: "false",
  MONGODB_URI: "mongodb://127.0.0.1:27017/archive_security_test",
  JWT_SECRET_USER: "isolated-security-test-secret-at-least-32-characters",
  CLOUD_NAME: "test-cloud",
  API_KEY: "test-key",
  API_SECRET: "synthetic-api-secret",
  GEMINI_API_KEY: "synthetic-gemini-key",
  CORS_ORIGINS: "http://localhost:5173,https://archive.example",
  PUBLIC_APP_URL: "http://localhost:5173",
  BCRYPT_COST: "4",
});
delete process.env.JWT_SECRET;
