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
it("paginates fetched title matches without duplicates", async () => {
  const { user, token } = await createUser();
  const rows = await models.ContentModel.insertMany(Array.from({ length: 3 }, () => ({ userId: user._id, title: "", meta: { title: "Fetched title" }, createdAt: new Date("2026-01-01") })));
  const ids: string[] = []; let cursor: string | undefined;
  do { const response = await api.get("/api/v1/content/search").query({ q: "Fetched", limit: 1, ...(cursor ? { cursor } : {}) }).set("Authorization", token).expect(200); ids.push(...response.body.searchResults.map((item: { _id: string }) => item._id)); cursor = response.body.nextCursor; } while (cursor);
  expect(new Set(ids)).toEqual(new Set(rows.map(item => item._id.toString()))); expect(ids).toHaveLength(3);
});
