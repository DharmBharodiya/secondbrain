import { createHash } from "node:crypto";
import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import { api, createUser, models, spendRateLimit } from "./helpers.js";
import { buildApp } from "../src/app.js";
import { createLogger, safeText } from "../src/logger.js";
import { tokenCreationLimiter } from "../src/middlewares/rateLimits.js";
import { createToken, verifyToken } from "../src/modules/tokens/service.js";

const as = (session: string) => ({
  create: (body: object) => api.post("/api/v1/tokens").set("Authorization", session).send(body),
  list: async () => (await api.get("/api/v1/tokens").set("Authorization", session).expect(200)).body.tokens,
  revoke: (id: string) => api.delete(`/api/v1/tokens/${id}`).set("Authorization", session),
});
const read = { name: "Laptop", scopes: ["read"] };
const day = 86_400_000;

it("shows the token once and stores only its hash", async () => {
  const { user, token: session } = await createUser(), tokens = as(session);
  const response = await tokens.create({ name: "  Laptop ", scopes: ["read", "write"] }).expect(201);
  const { token, details } = response.body;
  expect(token).toMatch(/^arc_[A-Za-z\d_-]{43}$/); expect(response.headers["cache-control"]).toBe("no-store");
  expect(details).toEqual({ id: expect.any(String), name: "Laptop", prefix: token.slice(0, 8), scopes: ["read", "write"], createdAt: expect.any(String), lastUsedAt: null, expiresAt: expect.any(String) });

  const stored = (await models.PersonalTokenModel.collection.findOne({ userId: user._id }))!;
  expect(stored.tokenHash).toBe(createHash("sha256").update(token).digest("hex"));
  expect(JSON.stringify(stored)).not.toContain(token.slice(8));
  const listed = await tokens.list();
  expect(listed).toEqual([details]);
  for (const secret of [token.slice(8), stored.tokenHash]) expect(JSON.stringify(listed)).not.toContain(secret);
  // Ordinary queries do not load the hash either.
  expect((await models.PersonalTokenModel.findOne().lean())!).not.toHaveProperty("tokenHash");
});
it("never logs a token, whether it is created, used, refused or part of an error", async () => {
  const lines: string[] = [], stream = new Writable({ write(chunk, _encoding, done) { lines.push(String(chunk)); done(); } });
  const app = request(buildApp({ logger: createLogger({ environment: "production", stream }) }));
  const { token: session } = await createUser();
  const { token } = (await app.post("/api/v1/tokens").set("Authorization", session).send(read).expect(201)).body;
  await app.post("/api/v1/mcp").set("Authorization", `Bearer ${token}`).send({}).expect(400);
  await app.post("/api/v1/mcp").set("Authorization", `Bearer ${token}`).set("Content-Type", "application/json").send("{").expect(400);
  await app.get("/api/v1/user").set("Authorization", `Bearer ${token}`).expect(401);
  expect(lines.length).toBeGreaterThanOrEqual(4);
  expect(lines.join("")).not.toContain(token.slice(8));
  expect(safeText(`failed for ${token}, sorry`)).toBe("failed for [REDACTED], sorry");
});
it("rejects invalid fields", async () => {
  const { token: session } = await createUser(), { create } = as(session);
  for (const body of [
    {}, { name: " ", scopes: ["read"] }, { name: "x".repeat(61), scopes: ["read"] }, { name: "x" }, { name: "x", scopes: [] }, { name: "x", scopes: ["write"] }, { name: "x", scopes: ["read", "admin"] },
    { ...read, expiresAt: "tomorrow" }, { ...read, expiresAt: new Date(Date.now() - 1000).toISOString() }, { ...read, expiresAt: null }, { ...read, expiresAt: null, neverExpires: false }, { ...read, neverExpires: "yes" },
    { ...read, neverExpires: true, expiresAt: new Date(Date.now() + day).toISOString() }, { ...read, tokenHash: "chosen" }, { ...read, userId: "someone" },
  ]) expect((await create(body).expect(400)).body.error.code).toBe("validation");
  expect(await models.PersonalTokenModel.countDocuments()).toBe(0);
});
it("lists and revokes only the caller's own tokens", async () => {
  const owner = await createUser(), other = await createUser("other"), mine = as(owner.token), theirs = as(other.token);
  const { token, details } = (await mine.create(read).expect(201)).body;
  expect(await theirs.list()).toEqual([]);
  await theirs.revoke(details.id).expect(404); await mine.revoke("nonsense").expect(400);
  expect(await verifyToken(token)).toMatchObject({ userId: owner.user._id, scopes: ["read"] });
  await mine.revoke(details.id).expect(200);
  expect(await verifyToken(token)).toBeNull(); expect(await mine.list()).toEqual([]);
  await mine.revoke(details.id).expect(404);
  for (const call of [api.get("/api/v1/tokens"), api.post("/api/v1/tokens").send(read), api.delete(`/api/v1/tokens/${details.id}`)]) await call.expect(401);
});
it("allows ten active tokens, also when requests arrive together, and does not count revoked or expired ones", async () => {
  const { user, token: session } = await createUser(), other = await createUser("other"), tokens = as(session);
  const made = await Promise.all(Array.from({ length: 13 }, () => createToken(user._id, 0, { name: "App", scopes: ["read"], expiresAt: null })));
  expect(made.filter(Boolean)).toHaveLength(10); expect(await models.PersonalTokenModel.countDocuments()).toBe(10);
  expect((await tokens.create(read).expect(409)).body.error.code).toBe("too_many_tokens");
  await as(other.token).create(read).expect(201);
  const [first, second] = await tokens.list();
  await tokens.revoke(first.id).expect(200); await tokens.create(read).expect(201);
  await models.PersonalTokenModel.updateOne({ _id: second.id }, { expiresAt: new Date(Date.now() - 1) }); await tokens.create(read).expect(201);
  await tokens.create(read).expect(409);
});
it("limits how many tokens a user can create in an hour", async () => {
  const { user, token: session } = await createUser();
  await spendRateLimit(tokenCreationLimiter, String(user._id), 20);
  expect((await as(session).create(read).expect(429)).body.error.code).toBe("rate_limited");
});
it("stops working once expired, and stays listed", async () => {
  const { token: session } = await createUser(), tokens = as(session);
  const expiresAt = new Date(Date.now() + day).toISOString();
  const { token } = (await tokens.create({ ...read, expiresAt }).expect(201)).body;
  expect(await verifyToken(token)).not.toBeNull();
  expect(await verifyToken(token, new Date(Date.now() + day + 1))).toBeNull();
  expect((await tokens.list())[0].expiresAt).toBe(expiresAt);
});
it("expires after 90 days unless another date is given, and never only when asked explicitly", async () => {
  const { token: session } = await createUser(), { create } = as(session);
  for (const body of [read, { ...read, neverExpires: false }]) {
    const { token, details } = (await create(body).expect(201)).body;
    expect(Date.parse(details.expiresAt) - Date.parse(details.createdAt)).toBeGreaterThan(90 * day - 60000); expect(Date.parse(details.expiresAt) - Date.parse(details.createdAt)).toBeLessThanOrEqual(90 * day);
    expect(await verifyToken(token, new Date(Date.now() + 89 * day))).not.toBeNull(); expect(await verifyToken(token, new Date(Date.now() + 90 * day + 1))).toBeNull();
  }
  for (const body of [{ ...read, neverExpires: true }, { ...read, expiresAt: null, neverExpires: true }]) {
    const { token, details } = (await create(body).expect(201)).body;
    expect(details.expiresAt).toBeNull(); expect(await verifyToken(token, new Date(Date.now() + 3650 * day))).not.toBeNull();
  }
});
it("records use at most once every five minutes", async () => {
  const { user } = await createUser(), { token } = (await createToken(user._id, 0, { name: "App", scopes: ["read"], expiresAt: null }))!;
  const start = Date.now(), lastUsed = async () => (await models.PersonalTokenModel.findOne().lean())!.lastUsedAt!.getTime();
  await verifyToken(token, new Date(start)); expect(await lastUsed()).toBe(start);
  await verifyToken(token, new Date(start + 4 * 60000)); expect(await lastUsed()).toBe(start);
  await verifyToken(token, new Date(start + 5 * 60000)); expect(await lastUsed()).toBe(start + 5 * 60000);
});
it("does not look up text that cannot be a token", async () => {
  const find = vi.spyOn(models.PersonalTokenModel, "findOne");
  for (const text of ["", "arc_", "arc_short", "eyJhbGciOiJIUzI1NiJ9.e30.x", `arc_${"x".repeat(44)}`, `arc_${"x".repeat(42)}$`]) expect(await verifyToken(text)).toBeNull();
  expect(find).not.toHaveBeenCalled(); find.mockRestore();
});
it("exports names and dates only, including revoked tokens", async () => {
  const { token: session } = await createUser(), tokens = as(session);
  const { token, details } = (await tokens.create(read).expect(201)).body; await tokens.revoke(details.id).expect(200);
  const { body } = await api.get("/api/v1/export").set("Authorization", session).expect(200);
  expect(body.connectedApps).toEqual([{ name: "Laptop", createdAt: details.createdAt, lastUsedAt: null, expiresAt: details.expiresAt, revokedAt: expect.any(String) }]);
  for (const secret of [token.slice(4), token.slice(0, 8), details.id, "tokenHash"]) expect(JSON.stringify(body)).not.toContain(secret);
});

describe("changing the password", () => {
  const change = (session: string, oldPassword = "test-password") => api.put("/api/v1/password").set("Authorization", session).send({ oldPassword, newPassword: "changed-password" });
  it("disconnects all of the user's apps, and nobody else's", async () => {
    const owner = await createUser(), other = await createUser("other"), mine = as(owner.token);
    const made = [(await mine.create(read).expect(201)).body, (await mine.create({ name: "Desktop", scopes: ["read", "write"] }).expect(201)).body];
    const theirs = (await as(other.token).create(read).expect(201)).body;
    const list = (token: string) => api.post("/api/v1/mcp").set("Accept", "application/json, text/event-stream").set("Authorization", `Bearer ${token}`).send({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    await change(owner.token, "wrong-password").expect(403);
    for (const { token } of made) await list(token).expect(200);

    const { body } = await change(owner.token).expect(200);
    expect(body).toMatchObject({ message: "Password updated.", appsDisconnected: true });
    for (const { token } of made) await list(token).expect(401);
    await list(theirs.token).expect(200);
    const session = as(body.token); expect(await session.list()).toEqual([]);
    expect(await models.PersonalTokenModel.countDocuments({ userId: owner.user._id, revokedAt: null })).toBe(0);
    // Tokens made afterwards work.
    await list((await session.create(read).expect(201)).body.token).expect(200);
  });
  it("says that apps were disconnected only if any were connected", async () => {
    const { user, token: session } = await createUser();
    const { details } = (await as(session).create(read).expect(201)).body;
    await models.PersonalTokenModel.updateOne({ _id: details.id }, { expiresAt: new Date(Date.now() - 1) });
    expect((await change(session).expect(200)).body.appsDisconnected).toBe(false);
    expect(await models.PersonalTokenModel.countDocuments({ userId: user._id, revokedAt: null })).toBe(0);
  });
  it("still ends their access and returns the new session if the tokens cannot be marked as revoked", async () => {
    const { token: session } = await createUser(), { token } = (await as(session).create(read).expect(201)).body;
    const update = vi.spyOn(models.PersonalTokenModel, "updateMany").mockImplementationOnce(() => { throw new Error("database unavailable"); });
    const { body } = await change(session).expect(200); update.mockRestore();
    expect(body.appsDisconnected).toBe(true); expect(await verifyToken(token)).toBeNull();
    await api.get("/api/v1/user").set("Authorization", body.token).expect(200);
  });
  it("does not accept a token requested by a session from before the change but saved after it", async () => {
    const { user } = await createUser();
    await models.UserModel.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
    const late = (await createToken(user._id, 0, { name: "Late", scopes: ["read"], expiresAt: null }))!;
    expect(await verifyToken(late.token)).toBeNull();
  });
});
