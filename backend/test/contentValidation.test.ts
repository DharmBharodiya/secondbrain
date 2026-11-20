import { expect, it } from "vitest";
import { api, createUser, createContent, models } from "./helpers.js";
import { UploadFile } from "../src/utils/UploadFile.js";
it.each([
  {}, { title: "Title", link: "javascript:alert(1)" }, { title: " " },
  { title: "x".repeat(201) }, { title: "Title", notes: "x".repeat(5001) },
  { title: "Title", tags: Array(21).fill("tag") }, { title: "Title", tags: [" "] },
  { title: "Title", sharing: "other" },
])("rejects invalid create input before side effects: %j", async (body) => {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send({ type: "default", ...body }).expect(400);
  expect(UploadFile).not.toHaveBeenCalled();
  expect(await models.TagModel.countDocuments()).toBe(0);
  expect(await models.ContentModel.countDocuments()).toBe(0);
});
it("rejects unknown update types", async () => {
  const { user, token } = await createUser();
  const content = await createContent(user._id);
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ type: "unknown" }).expect(400);
});
it("trims valid content and defaults sharing to private", async () => {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token)
    .send({ title: " x ", type: "default", tags: [" tag "] }).expect(201);
  expect(await models.ContentModel.findOne()).toMatchObject({ title: "x", sharing: "private" });
  expect(await models.TagModel.findOne()).toMatchObject({ title: "tag" });
});
