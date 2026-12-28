import { describe, expect, it } from "vitest";
import { DEFAULT_ECHO_MIN_SIMILARITY } from "../src/config/embeddingDefaults.js";

const valid = {
  MONGODB_URI: "mongodb://127.0.0.1:27017/archive_security_test",
  JWT_SECRET_USER: "synthetic-test-secret-with-at-least-32-characters",
  CLOUD_NAME: "test-cloud", API_KEY: "test-key", API_SECRET: "synthetic-api-secret",
  GEMINI_API_KEY: "synthetic-gemini-key",
  CORS_ORIGINS: "http://localhost:5173, https://archive.example",
  PUBLIC_APP_URL: "https://archive.example",
};

describe("O02/S03 validated configuration", () => {
  it("enables the worker by default and permits explicitly disabling it", async () => {
    const { loadEnv } = await import("../src/config/env.js");
    expect(loadEnv(valid).WORKER_ENABLED).toBe(true);
    expect(loadEnv({ ...valid, WORKER_ENABLED: "false" }).WORKER_ENABLED).toBe(false);
    expect(() => loadEnv({ ...valid, WORKER_ENABLED: "maybe" })).toThrow(/WORKER_ENABLED/);
  });
  it("accepts Render's one-hop trust proxy setting as a number", async () => {
    const { loadEnv } = await import("../src/config/env.js");
    expect(loadEnv({ ...valid, TRUST_PROXY: "1" }).TRUST_PROXY).toBe(1);
  });
  it("reads the search weights and rejects impossible ones", async () => {
    const { loadEnv } = await import("../src/config/env.js");
    expect(loadEnv(valid)).toMatchObject({ SEARCH_MIN_SIMILARITY: 0.65, SEARCH_LEXICAL_WEIGHT: 0.25, SEARCH_LEXICAL_TOP: 50, ECHO_MIN_SIMILARITY: DEFAULT_ECHO_MIN_SIMILARITY });
    expect(loadEnv({ ...valid, SEARCH_LEXICAL_WEIGHT: "0", SEARCH_LEXICAL_TOP: "10" })).toMatchObject({ SEARCH_LEXICAL_WEIGHT: 0, SEARCH_LEXICAL_TOP: 10 });
    expect(() => loadEnv({ ...valid, SEARCH_LEXICAL_WEIGHT: "-1" })).toThrow(/SEARCH_LEXICAL_WEIGHT/);
    expect(() => loadEnv({ ...valid, SEARCH_LEXICAL_TOP: "51" })).toThrow(/SEARCH_LEXICAL_TOP/);
  });
  it.each([undefined, "", "  "])("treats a missing or blank Gemini key as unset (%j)", async GEMINI_API_KEY => {
    const { loadEnv } = await import("../src/config/env.js");
    expect(loadEnv({ ...valid, GEMINI_API_KEY }).GEMINI_API_KEY).toBeUndefined();
  });
  it("rejects missing and short JWT secrets", async () => {
    const { loadEnv } = await import("../src/config/env.js");
    expect(() => loadEnv({})).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ ...valid, JWT_SECRET_USER: undefined })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({ ...valid, JWT_SECRET_USER: "too-short" })).toThrow(/JWT_SECRET/);
  });

  it("uses the compatibility secret and freezes parsed defaults", async () => {
    const { loadEnv } = await import("../src/config/env.js");
    const parsed = loadEnv(valid);
    expect(parsed.JWT_SECRET === valid.JWT_SECRET_USER).toBe(true);
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.CORS_ORIGINS)).toBe(true);
    expect(parsed).toMatchObject({
      NODE_ENV: "development", PORT: 8000, BCRYPT_COST: 12,
      JWT_TTL: "7d", UPLOAD_MAX_BYTES: 10 * 1024 * 1024,
      TRUST_PROXY: false,
      CORS_ORIGINS: ["http://localhost:5173", "https://archive.example"],
    });
  });

  it("accepts JWT_SECRET as the canonical key", async () => {
    const { loadEnv } = await import("../src/config/env.js");
    const secret = "canonical-synthetic-secret-at-least-32-characters";
    expect(loadEnv({ ...valid, JWT_SECRET: secret }).JWT_SECRET === secret).toBe(true);
  });

  it.each([
    ["PORT", "0"], ["MONGODB_URI", "not-a-mongo-uri"],
    ["BCRYPT_COST", "3"], ["JWT_TTL", "forever"],
    ["UPLOAD_MAX_BYTES", "0"], ["CORS_ORIGINS", "not-an-origin"],
    ["PUBLIC_APP_URL", "not-a-url"],
    ["TRUST_PROXY", "maybe"],
  ])("rejects an invalid %s while reporting keys only", async (key, value) => {
    const { loadEnv } = await import("../src/config/env.js");
    try {
      loadEnv({ ...valid, [key]: value });
      expect.fail("Expected invalid configuration to throw");
    } catch (error) {
      expect((error as Error).message).toBe(`Invalid environment variables: ${key}`);
    }
  });

  it("parses an explicitly enabled trust proxy setting", async () => {
    const { loadEnv } = await import("../src/config/env.js");
    expect(loadEnv({ ...valid, TRUST_PROXY: "true" }).TRUST_PROXY).toBe(true);
  });
});
