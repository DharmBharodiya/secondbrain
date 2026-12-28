import { expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
import { contentDTOSchema as dtoSchema, publicContentDTOSchema, searchResultSchema } from "../src/shared/contentSchema.js";

it("advances updatedAt on edit without replacing existing createdAt", async () => {
  const { user, token } = await createUser();
  const original = new Date("2020-01-01T00:00:00Z");
  const content = await models.ContentModel.create({ title: "Before", userId: user._id, createdAt: original, updatedAt: original });
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ title: "After" }).expect(200);
  const updated = await models.ContentModel.findById(content._id);
  expect(updated!.createdAt).toEqual(original);
  expect(updated!.updatedAt.getTime()).toBeGreaterThan(content.updatedAt.getTime());
});

it("uses the same populated content DTO for library, stars and search, and its public subset on boards", async () => {
  const { user, token } = await createUser();
  const tag = await models.TagModel.create({ title: "Readable tag" });
  const content = await models.ContentModel.create({ title: "Contract", userId: user._id, sharing: "public", tags: [tag._id], canonicalUrl: "https://example.com/story", provider: "article", meta: { title: "Metadata", description: "Description" }, enrichment: { status: "done" } });
  await models.StarModel.create({ userId: user._id, contentId: content._id });
  await models.LinkModel.create({ userId: user._id, hash: "contract", share: true });
  const library = await api.get("/api/v1/content").set("Authorization", token).expect(200);
  const stars = await api.get("/api/v1/star").set("Authorization", token).expect(200);
  const board = await api.get("/api/v1/brain/contract").expect(200);
  const search = await api.get("/api/v1/content/search/Contract").set("Authorization", token).expect(200);
  const { matchReasons, ...found } = searchResultSchema.parse(search.body.searchResults[0]);
  expect(matchReasons).toEqual(["title"]);
  const items = [library.body.contents[0], stars.body.starredPosts[0].contentId, found];
  for (const item of items) {
    expect(dtoSchema.parse(item)).toEqual(items[0]);
    expect(item.tags).toEqual([{ _id: tag._id.toString(), title: "Readable tag" }]);
    expect(item).toMatchObject({ canonicalUrl: "https://example.com/story", provider: "article", meta: { title: "Metadata" }, enrichment: { status: "done" } });
  }
  expect(publicContentDTOSchema.parse(board.body.content[0])).toEqual(publicContentDTOSchema.strip().parse(items[0]));
});

it("clears explicit null/empty fields while preserving omitted fields", async () => {
  const { user, token } = await createUser();
  const tag = await models.TagModel.create({ title: "tag" });
  const content = await models.ContentModel.create({ userId: user._id, title: "Keep", type: "note", notes: "Notes", link: "https://example.com", tags: [tag._id], sharing: "private" });
  const update = (body: unknown) => api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send(body);
  await update({ notes: null }).expect(200);
  expect(await models.ContentModel.findById(content._id)).toMatchObject({ title: "Keep", notes: null, link: "https://example.com", tags: [tag._id] });
  await update({ link: "", tags: [] }).expect(200);
  expect(await models.ContentModel.findById(content._id)).toMatchObject({ title: "Keep", notes: null, link: null, tags: [] });
  await update({ notes: "Again", tags: ["tag"] }).expect(200);
  await update({ notes: "", link: null, tags: null }).expect(200);
  expect(await models.ContentModel.findById(content._id)).toMatchObject({ title: "Keep", notes: null, link: null, tags: [] });
  await update({ title: null }).expect(400);
  await update({ title: " " }).expect(400);
});
it("reads one of the caller's own items by ID, in the shape the list uses", async () => {
  const { user, token } = await createUser(); const other = await createUser("other");
  const [own, foreign] = await models.ContentModel.create([{ userId: user._id, title: "Mine", type: "note" }, { userId: other.user._id, title: "Theirs", sharing: "public" }]);
  const read = (id: unknown) => api.get(`/api/v1/content/${id}`).set("Authorization", token);
  const [listed] = (await api.get("/api/v1/content").set("Authorization", token).expect(200)).body.contents;
  expect((await read(own!._id).expect(200)).body).toEqual({ content: listed });
  await read(foreign!._id).expect(404); await read(new mongoose.Types.ObjectId()).expect(404);
  expect((await read("nope").expect(400)).body.error.code).toBe("invalid_id");
  await api.get(`/api/v1/content/${own!._id}`).expect(401);
});
