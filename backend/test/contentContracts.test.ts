import { expect, it } from "vitest";
import { api, createUser, models } from "./helpers.js";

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
