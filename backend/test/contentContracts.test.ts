import { expect, it } from "vitest";
import { api, createUser, models } from "./helpers.js";
import { z } from "zod";

const dtoSchema = z.object({
  _id: z.string(), title: z.string(), type: z.enum(["youtube", "twitter", "instagram", "article", "spotify", "note", "quote", "default", "pinterest", "image"]),
  link: z.string(), notes: z.string(), tags: z.array(z.object({ _id: z.string(), title: z.string() }).strict()),
  imageUrl: z.string(), sharing: z.enum(["public", "private"]), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}).strict();

it("advances updatedAt on edit without replacing existing createdAt", async () => {
  const { user, token } = await createUser();
  const original = new Date("2020-01-01T00:00:00Z");
  const content = await models.ContentModel.create({ title: "Before", userId: user._id, createdAt: original, updatedAt: original });
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ title: "After" }).expect(200);
  const updated = await models.ContentModel.findById(content._id);
  expect(updated!.createdAt).toEqual(original);
  expect(updated!.updatedAt.getTime()).toBeGreaterThan(content.updatedAt.getTime());
});

it("uses the same populated content DTO for library, stars, board and search", async () => {
  const { user, token } = await createUser();
  const tag = await models.TagModel.create({ title: "Readable tag" });
  const content = await models.ContentModel.create({ title: "Contract", userId: user._id, sharing: "public", tags: [tag._id] });
  await models.StarModel.create({ userId: user._id, contentId: content._id });
  await models.LinkModel.create({ userId: user._id, hash: "contract", share: true });
  const library = await api.get("/api/v1/content").set("Authorization", token).expect(200);
  const stars = await api.get("/api/v1/star").set("Authorization", token).expect(200);
  const board = await api.get("/api/v1/brain/contract").expect(200);
  const search = await api.get("/api/v1/content/search/Contract").set("Authorization", token).expect(200);
  const items = [library.body.contents[0], stars.body.starredPosts[0].contentId, board.body.content[0], search.body.searchResults[0]];
  for (const item of items) {
    expect(dtoSchema.parse(item)).toEqual(items[0]);
    expect(item.tags).toEqual([{ _id: tag._id.toString(), title: "Readable tag" }]);
  }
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
