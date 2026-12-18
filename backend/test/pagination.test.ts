import { expect, it } from "vitest";
import { api, createUser, models } from "./helpers.js";

it("always bounds library pages and pages identical timestamps without duplicates or omissions", async () => {
  const { user, token } = await createUser();
  const items = await models.ContentModel.insertMany(Array.from({ length: 105 }, (_, i) => ({ title: `Item ${i}`, userId: user._id, createdAt: new Date("2020-01-01") })));
  const first = await api.get("/api/v1/content").set("Authorization", token).expect(200);
  expect(first.body.contents).toHaveLength(50);
  expect(first.body.nextCursor).toEqual(expect.any(String));
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const response = await api.get("/api/v1/content").query({ limit: 17, ...(cursor ? { cursor } : {}) }).set("Authorization", token).expect(200);
    ids.push(...response.body.contents.map((item: { _id: string }) => item._id));
    cursor = response.body.nextCursor;
  } while (cursor);
  expect(ids).toEqual(items.map(item => item._id.toString()).sort().reverse());
  expect(new Set(ids).size).toBe(105);
  await api.get("/api/v1/content?limit=101").set("Authorization", token).expect(400);
  await api.get("/api/v1/content?cursor=invalid").set("Authorization", token).expect(400);
});
it("paginates only owned, live starred content by content timestamp", async () => {
  const { user, token } = await createUser();
  const other = await createUser("other");
  const items = await models.ContentModel.insertMany(Array.from({ length: 5 }, (_, i) => ({ title: `Star ${i}`, userId: user._id, createdAt: new Date("2020-01-01") })));
  const foreign = await models.ContentModel.create({ userId: other.user._id, title: "Hidden" });
  await models.StarModel.insertMany([...items, foreign].map(item => ({ userId: user._id, contentId: item._id })));
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const response = await api.get("/api/v1/star").query({ limit: 2, ...(cursor ? { cursor } : {}) }).set("Authorization", token).expect(200);
    ids.push(...response.body.starredPosts.map((star: { contentId: { _id: string } }) => star.contentId._id));
    cursor = response.body.nextCursor;
  } while (cursor);
  expect(ids).toEqual(items.map(item => item._id.toString()).sort().reverse());
});
it("searches notes and tag names literally, scopes ownership, and preserves type/star filters", async () => {
  const { user, token } = await createUser();
  const other = await createUser("other");
  const tag = await models.TagModel.create({ title: "a(b[c" });
  const note = await models.ContentModel.create({ title: "Note", type: "note", notes: "a(b[c", userId: user._id });
  const tagged = await models.ContentModel.create({ title: "Tagged", type: "article", tags: [tag._id], userId: user._id });
  await models.ContentModel.create({ title: "Hidden", notes: "a(b[c", userId: other.user._id });
  await models.StarModel.create({ userId: user._id, contentId: tagged._id });
  const search = (params: Record<string, string>) => api.get("/api/v1/content/search").query({ q: "a(b[c", ...params }).set("Authorization", token).expect(200);
  const response = await search({ limit: "1" });
  expect(response.body.searchResults).toHaveLength(1);
  expect(response.body.nextCursor).toEqual(expect.any(String));
  const next = await search({ limit: "1", cursor: response.body.nextCursor });
  expect(new Set([...response.body.searchResults, ...next.body.searchResults].map(item => item._id))).toEqual(new Set([note._id.toString(), tagged._id.toString()]));
  expect((await search({ type: "note" })).body.searchResults.map((item: { _id: string }) => item._id)).toEqual([note._id.toString()]);
  expect((await search({ starred: "true" })).body.searchResults.map((item: { _id: string }) => item._id)).toEqual([tagged._id.toString()]);
});
