import { expect, it } from "vitest";
import { api, createUser, models } from "./helpers.js";
it.each(["title", "description", "siteName"])("searches fetched meta.%s without a user title", async field => {
  const { user, token } = await createUser(); const other = await createUser("other");
  const owned = await models.ContentModel.create({ userId: user._id, title: "", link: "https://example.com", meta: { [field]: "Photography a(b[c" } });
  await models.ContentModel.create({ userId: other.user._id, title: "", meta: { [field]: "Photography a(b[c" } });
  const result = await api.get("/api/v1/content/search").query({ q: "a(b[c", limit: 1 }).set("Authorization", token).expect(200);
  expect(result.body.searchResults.map((item: { _id: string }) => item._id)).toEqual([owned._id.toString()]);
  expect(result.body.nextCursor).toBeNull();
});
it("returns fetched title matches as one ranked page of at most 50", async () => {
  const { user, token } = await createUser();
  await models.ContentModel.insertMany(Array.from({ length: 60 }, () => ({ userId: user._id, title: "", meta: { title: "Fetched title" }, createdAt: new Date("2026-01-01") })));
  const search = (params: object) => api.get("/api/v1/content/search").query({ q: "Fetched", ...params }).set("Authorization", token).expect(200);
  const { body } = await search({ limit: 100 });
  expect(new Set(body.searchResults.map((item: { _id: string }) => item._id)).size).toBe(50);
  expect(body.nextCursor).toBeNull();
  expect((await search({ limit: 3 })).body.searchResults).toHaveLength(3);
});
it("ends paging for a client still holding a cursor from an older version", async () => {
  const { user, token } = await createUser();
  await models.ContentModel.create({ userId: user._id, title: "Fetched title" });
  const cursor = Buffer.from(JSON.stringify({ v: 1, at: new Date().toISOString(), id: "a".repeat(24) })).toString("base64url");
  const { body } = await api.get("/api/v1/content/search").query({ q: "Fetched", cursor }).set("Authorization", token).expect(200);
  expect(body).toMatchObject({ searchResults: [], nextCursor: null });
});
