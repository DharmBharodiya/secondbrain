import { afterEach, expect, it, vi } from "vitest";
import { api, createUser, createContent, models } from "./helpers.js";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
it("returns validation JSON for a malformed URL", async () => {
  const { token } = await createUser();
  const response = await api.post("/api/v1/content").set("Authorization", token)
    .send({ title: "Title", type: "default", link: "not-a-url" }).expect(400);
  expect(response.body.error.code).toBe("validation");
});
it("does not reset sharing when updating an unrelated field", async () => {
  const { user, token } = await createUser();
  const content = await createContent(user._id, "public");
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token)
    .send({ title: "Updated title" }).expect(200);
  expect((await models.ContentModel.findById(content._id))?.sharing).toBe("public");
});
it.each(["put", "delete"] as const)("returns invalid_id for malformed content IDs on %s", async (method) => {
  const { token } = await createUser();
  const response = await api[method]("/api/v1/content/invalid").set("Authorization", token)
    .send({ title: "Valid title" }).expect(400);
  expect(response.body.error.code).toBe("invalid_id");
  expect(response.body.message).toBe(response.body.error.message);
});
it("returns validation fields and a compatible top-level message", async () => {
  const { token } = await createUser();
  const response = await api.post("/api/v1/content").set("Authorization", token).send({ type: "default" }).expect(400);
  expect(response.body.error.code).toBe("validation");
  expect(response.body.error.fields).toBeDefined();
  expect(response.body.message).toBe(response.body.error.message);
  expect(typeof response.body.message).toBe("string");
});
it("returns JSON 404 with compatible message", async () => {
  const response = await api.get("/api/v1/no-route").expect(404);
  expect(response.body.message).toBe(response.body.error.message);
  expect(typeof response.body.message).toBe("string");
});
it("hides unknown errors and stacks in production", async () => {
  vi.stubEnv("NODE_ENV", "production");
  const { token } = await createUser();
  vi.spyOn(models.ContentModel, "find").mockImplementationOnce(() => { throw new Error("private database detail"); });
  const response = await api.get("/api/v1/content/search/test").set("Authorization", token).expect(500);
  expect(response.body.error.code).toBe("internal");
  expect(response.body.message).toBe(response.body.error.message);
  expect(JSON.stringify(response.body).includes("private database detail")).toBe(false);
  expect(response.body).not.toHaveProperty("stack");
});
