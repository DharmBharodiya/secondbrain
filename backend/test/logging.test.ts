import { afterEach, expect, it, vi } from "vitest";
import { Writable } from "node:stream";
import request from "supertest";
import { api, createUser, models } from "./helpers.js";
import { buildApp } from "../src/app.js";
import { createLogger } from "../src/logger.js";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
function captured() {
  const lines: string[] = [];
  const stream = new Writable({ write(chunk, _encoding, done) { lines.push(String(chunk)); done(); } });
  return { lines, logger: createLogger({ environment: "production", stream }) };
}
it("redacts public-tagline fields too, in case a user entered a credential", () => {
  const { lines, logger } = captured();
  logger.info({ sharedQuote: "synthetic-accidental-credential", nested: { sharedQuote: "synthetic-nested-tagline" } }, "Redaction test");
  expect(lines.join("\n")).not.toContain("synthetic-accidental-credential");
  expect(lines.join("\n")).not.toContain("synthetic-nested-tagline");
});
it("returns generated and incoming request IDs consistently through authentication", async () => {
  const first = await api.get("/healthz").expect(200);
  expect(first.headers["x-request-id"]).toMatch(/^[a-f\d-]{36}$/);
  const { token } = await createUser();
  const { lines, logger } = captured();
  const response = await request(buildApp({ logger })).get("/api/v1/user").set("Authorization", token).set("x-request-id", "trace-from-client").expect(200);
  expect(response.headers["x-request-id"]).toBe("trace-from-client");
  expect(lines.map(line => JSON.parse(line)).some(line => line.requestId === "trace-from-client")).toBe(true);
});
it("logs signin without passwords, authorization, cookies, query secrets or response tokens", async () => {
  const { user, password } = await createUser();
  const { lines, logger } = captured();
  const response = await request(buildApp({ logger })).post("/api/v1/signin?token=synthetic-query-secret")
    .set("Authorization", "Bearer synthetic-header-secret").set("Cookie", "session=synthetic-cookie-secret")
    .send({ username: user.username, password }).expect(200);
  expect(lines.length).toBeGreaterThan(0);
  const output = lines.join("\n");
  for (const secret of [password, response.body.token, "synthetic-header-secret", "synthetic-cookie-secret", "synthetic-query-secret"]) expect(output).not.toContain(secret);
  logger.info({ password: "synthetic-password-field", data: { token: "synthetic-token-field", nested: { oldPassword: "synthetic-nested-password" } } }, "Redaction test");
  for (const secret of ["synthetic-password-field", "synthetic-token-field", "synthetic-nested-password"]) expect(lines.join("\n")).not.toContain(secret);
  expect(lines.join("\n")).toContain("[REDACTED]");
});
it("logs middleware failures with the request ID and returns the safe envelope", async () => {
  const { token } = await createUser();
  vi.stubEnv("NODE_ENV", "production");
  const { lines, logger } = captured();
  vi.spyOn(models.ContentModel, "find").mockImplementationOnce(() => { throw new Error("synthetic-private-error"); });
  const response = await request(buildApp({ logger })).get("/api/v1/content").set("Authorization", token).set("x-request-id", "failed-request").expect(500);
  expect(response.body.error).toEqual({ code: "internal", message: "Server error." });
  const errors = lines.map(line => JSON.parse(line)).filter(line => line.msg === "Request failed");
  expect(errors[0]).toMatchObject({ requestId: "failed-request", route: "/content", err: { type: "Error" } });
  expect(JSON.stringify(errors)).not.toContain("synthetic-private-error");
  expect(JSON.stringify(errors)).not.toContain("stack");
  expect(lines.join("\n")).not.toContain('"stack"');
});
