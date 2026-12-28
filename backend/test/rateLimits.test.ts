import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, app, createUser, models } from "./helpers.js";

const clockStart = Date.now();
let window = 0;
beforeEach(() => {
  // Move only Date between cases; DB/network timers remain real. This also
  // proves the default stores expire windows without production reset hooks.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clockStart + ++window * 2 * 60 * 60 * 1000);
});
afterEach(() => vi.useRealTimers());

describe("S07 authentication and user rate limits", () => {
  it("blocks the 11th signin per IP with JSON and resets after 15 minutes", async () => {
    for (let i = 0; i < 10; i++) {
      await api.post("/api/v1/signin").send({ username: "missing-user", password: "test-password" }).expect(401);
    }
    const response = await api.post("/api/v1/signin")
      .send({ username: "missing-user", password: "test-password" }).expect(429);
    expect(response.body).toEqual({ error: { code: "rate_limited", message: expect.any(String) } });
    expect(response.headers["retry-after"]).toBeDefined();
    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1);
    await api.post("/api/v1/signin").send({ username: "missing-user", password: "test-password" }).expect(401);
  });

  it("blocks the sixth signup per IP in an hour", async () => {
    for (let i = 0; i < 5; i++) {
      await api.post("/api/v1/signup").send({}).expect(400);
    }
    const response = await api.post("/api/v1/signup").send({}).expect(429);
    expect(response.body.error.code).toBe("rate_limited");
  });

  it("limits chat-ai to 30 per hour independently for each user on the same IP", async () => {
    const first = await createUser("first-user");
    const second = await createUser("second-user");
    for (let i = 0; i < 30; i++) {
      await api.post("/api/v1/chat-ai").set("Authorization", first.token)
        .send({ question: "anything saved" }).expect(200);
    }
    const response = await api.post("/api/v1/chat-ai").set("Authorization", first.token)
      .send({ question: "anything saved" }).expect(429);
    expect(response.body.error.code).toBe("rate_limited");
    await api.post("/api/v1/chat-ai").set("Authorization", second.token)
      .send({ question: "anything saved" }).expect(200);
  });

  it("limits password changes to 5 per user per 15 minutes, counting wrong passwords", async () => {
    const first = await createUser("first-user");
    const second = await createUser("second-user");
    const change = (token: string, oldPassword: string) => api.put("/api/v1/password").set("Authorization", token)
      .send({ oldPassword, newPassword: "changed-password" });
    for (let i = 0; i < 5; i++) await change(first.token, "wrong-password").expect(403);
    const response = await change(first.token, first.password).expect(429);
    expect(response.body).toEqual({ error: { code: "rate_limited", message: expect.any(String) } });
    await api.post("/api/v1/signin").send({ username: "first-user", password: first.password }).expect(200);
    await change(second.token, second.password).expect(200);
    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1);
    await change(first.token, first.password).expect(200);
  });

  it("limits content creation to 60 per user per hour before writing content", async () => {
    const first = await createUser("first-user");
    const second = await createUser("second-user");
    for (let i = 0; i < 60; i++) {
      await api.post("/api/v1/content").set("Authorization", first.token)
        .send({ title: "Test content", type: "default", sharing: "private" }).expect(201);
    }
    const response = await api.post("/api/v1/content").set("Authorization", first.token)
      .send({ title: "Blocked content" }).expect(429);
    expect(response.body.error.code).toBe("rate_limited");
    expect(await models.ContentModel.countDocuments({ userId: first.user._id })).toBe(60);
    await api.post("/api/v1/content").set("Authorization", second.token)
      .send({ title: "Second user's content", type: "default" }).expect(201);
  });

  it("limits search to 60 per user per minute across both search URLs, and resets after a minute", async () => {
    const first = await createUser("first-user");
    const second = await createUser("second-user");
    const search = (token: string, path = "/content/search?q=note") => api.get("/api/v1" + path).set("Authorization", token);
    for (let i = 0; i < 60; i++) await search(first.token, i % 2 ? "/content/search/note" : undefined).expect(200);
    const response = await search(first.token).expect(429);
    expect(response.body).toEqual({ error: { code: "rate_limited", message: expect.any(String) } });
    expect(response.headers["retry-after"]).toBeDefined();
    await search(first.token, "/content/search/note").expect(429);
    await search(second.token).expect(200);
    await api.get("/api/v1/content").set("Authorization", first.token).expect(200);
    vi.setSystemTime(Date.now() + 60 * 1000 + 1);
    await search(first.token).expect(200);
  });

  it("requires authentication before applying per-user limits", async () => {
    await api.post("/api/v1/chat-ai").send({ question: "anything saved" }).expect(401);
    await api.post("/api/v1/content").send({ title: "No user" }).expect(401);
    await api.get("/api/v1/content/search?q=note").expect(401);
  });

  it("defaults trust proxy to false", () => {
    expect(app.get("trust proxy")).toBe(false);
  });
});
