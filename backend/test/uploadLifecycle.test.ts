import { getLogger } from "../src/logger.js";
import { afterEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
import { UploadFile } from "../src/utils/UploadFile.js";
import cloudinary from "../src/config/cloudinary.js";
afterEach(() => vi.restoreAllMocks());
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
async function upload(token: string) {
  return api.post("/api/v1/content").set("Authorization", token).field("title", "Image").field("type", "image")
    .attach("file", png, { filename: "image.png", contentType: "image/png" });
}
it("stores asset metadata and compensates if persistence fails after upload", async () => {
  const { token } = await createUser();
  vi.mocked(UploadFile).mockResolvedValue({ secure_url: "https://images.example/image.png", public_id: "archive/image", resource_type: "image" });
  const destroy = vi.spyOn(cloudinary.uploader, "destroy").mockResolvedValue({ result: "ok" });
  expect((await upload(token)).status).toBe(201);
  expect(await models.ContentModel.findOne()).toMatchObject({ imagePublicId: "archive/image", imageResourceType: "image" });
  vi.spyOn(models.ContentModel, "create").mockRejectedValueOnce(new Error("Synthetic persistence failure"));
  expect((await upload(token)).status).toBe(500);
  expect(destroy).toHaveBeenCalledWith("archive/image", { resource_type: "image", invalidate: true });
});
it.each([false, true])("deletes stars and attempts asset cleanup without blocking success (provider failure: %s)", async failure => {
  const { user, token } = await createUser();
  const content = await models.ContentModel.create({ userId: user._id, title: "Image", imagePublicId: "archive/owned", imageResourceType: "image" });
  await models.StarModel.create({ userId: user._id, contentId: content._id });
  const destroy = vi.spyOn(cloudinary.uploader, "destroy").mockImplementation(async () => {
    expect(await models.StarModel.countDocuments({ contentId: content._id })).toBe(0);
    if (failure) throw new Error("Synthetic provider failure");
    return { result: "ok" };
  });
  const log = vi.spyOn(getLogger(), "error").mockImplementation(() => {});
  await api.delete(`/api/v1/content/${content._id}`).set("Authorization", token).expect(200);
  expect(await models.ContentModel.findById(content._id)).toBeNull();
  expect(await models.StarModel.countDocuments()).toBe(0);
  expect(destroy).toHaveBeenCalledWith("archive/owned", { resource_type: "image", invalidate: true });
  if (failure) expect(log).toHaveBeenCalled();
});
it("does not destroy legacy assets without public IDs or foreign content", async () => {
  const { user, token } = await createUser();
  const other = await createUser("other");
  const foreign = await models.ContentModel.create({ userId: other.user._id, title: "Other", imagePublicId: "archive/other" });
  const legacy = await models.ContentModel.create({ userId: user._id, title: "Legacy", imageUrl: "https://images.example/old.png" });
  const destroy = vi.spyOn(cloudinary.uploader, "destroy").mockResolvedValue({ result: "ok" });
  await api.delete(`/api/v1/content/${foreign._id}`).set("Authorization", token).expect(404);
  await api.delete(`/api/v1/content/${legacy._id}`).set("Authorization", token).expect(200);
  expect(destroy).not.toHaveBeenCalled();
});
