import { expect, it } from "vitest";
import { api, createUser, models } from "./helpers.js";
it("reads disabled state for a board that has never been shared", async () => {
  const { token } = await createUser();
  const response = await api.get("/api/v1/brain/share").set("Authorization", token).expect(200);
  expect(response.body).toEqual({ enabled: false, path: null });
});
it("uses the same contract for first enable, re-enable, and disable", async () => {
  const { token } = await createUser();
  const first = await api.post("/api/v1/brain/share").set("Authorization", token).send({ share: true }).expect(200);
  const again = await api.post("/api/v1/brain/share").set("Authorization", token).send({ share: true }).expect(200);
  expect(Object.keys(first.body).sort()).toEqual(["enabled", "message", "path"]);
  expect(again.body).toEqual(first.body);
  expect(first.body.enabled).toBe(true);
  expect(first.body.path).toMatch(/^\/brain\//);
  expect(await models.LinkModel.countDocuments()).toBe(1);
  const read = await api.get("/api/v1/brain/share").set("Authorization", token).expect(200);
  expect(read.body).toEqual({ enabled: true, path: first.body.path });
  const disabled = await api.post("/api/v1/brain/share").set("Authorization", token).send({ share: false }).expect(200);
  expect(disabled.body).toEqual({ enabled: false, path: first.body.path, message: "Sharing restricted." });
  const reenabled = await api.post("/api/v1/brain/share").set("Authorization", token).send({ share: true }).expect(200);
  expect(reenabled.body).toEqual(first.body);
});
it("returns 404 only when disabling a board that never existed", async () => {
  const { token } = await createUser();
  await api.post("/api/v1/brain/share").set("Authorization", token).send({ share: false }).expect(404);
});
it("requires login to read the owner's sharing state", async () => {
  await api.get("/api/v1/brain/share").expect(401);
});
