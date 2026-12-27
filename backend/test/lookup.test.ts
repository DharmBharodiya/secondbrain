import { expect, it } from "vitest";
import { api, createUser, models, spendRateLimit } from "./helpers.js";
import { lookupLimiter } from "../src/middlewares/rateLimits.js";
const lookup = (token: string, url?: string) => api.get("/api/v1/content/lookup").query(url === undefined ? {} : { url }).set("Authorization", token);
it.each([
  ["https://example.com/story?id=1", "https://EXAMPLE.com/story?utm_source=mail&id=1&fbclid=x#part"],
  ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?si=share"],
  ["https://youtu.be/dQw4w9WgXcQ", "https://m.youtube.com/shorts/dQw4w9WgXcQ"],
])("finds %s when looking up %s and still allows saving it again", async (saved, variant) => {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send({ link: saved }).expect(201);
  const { body } = await lookup(token, variant).expect(200);
  expect(body.matches).toHaveLength(1);
  expect(body.matches[0]).toMatchObject({ link: saved, title: "", notes: "", tags: [], sharing: "private", createdAt: expect.any(String), enrichment: { status: "pending" } });
  expect(body.matches[0]).not.toHaveProperty("userId");
  await api.post("/api/v1/content").set("Authorization", token).send({ link: variant }).expect(201);
  expect(await models.ContentModel.countDocuments()).toBe(2);
});
it("never returns another user's item, even a public one", async () => {
  const owner = await createUser(), other = await createUser("other");
  await api.post("/api/v1/content").set("Authorization", other.token).send({ link: "https://example.com/story", sharing: "public" }).expect(201);
  expect((await lookup(owner.token, "https://example.com/story").expect(200)).body).toEqual({ matches: [] });
});
it("returns at most three matches, newest first", async () => {
  const { user, token } = await createUser();
  await models.ContentModel.insertMany([2, 4, 1, 3].map(day => ({ userId: user._id, title: `Day ${day}`, link: "https://example.com/a", canonicalUrl: "https://example.com/a", createdAt: new Date(2025, 0, day) })));
  const { body } = await lookup(token, "https://example.com/a").expect(200);
  expect(body.matches.map((item: { title: string }) => item.title)).toEqual(["Day 4", "Day 3", "Day 2"]);
});
it("requires authentication and a single valid URL", async () => {
  await api.get("/api/v1/content/lookup").query({ url: "https://example.com" }).expect(401);
  const { token } = await createUser();
  for (const url of [undefined, "", "a note", "javascript:alert(1)", "https://user:password@example.com", "https://example.com/a my thoughts"]) await lookup(token, url).expect(400);
  await api.get("/api/v1/content/lookup?url=https://a.example&url=https://b.example").set("Authorization", token).expect(400);
});
it("limits lookups to 120 per user in 15 minutes", async () => {
  const { user, token } = await createUser(), other = await createUser("other");
  await spendRateLimit(lookupLimiter, user._id.toString(), 119); await lookup(token, "https://example.com").expect(200);
  expect((await lookup(token, "https://example.com").expect(429)).body.error.code).toBe("rate_limited");
  await lookup(other.token, "https://example.com").expect(200);
});
