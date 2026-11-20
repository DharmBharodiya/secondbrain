import { afterEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
afterEach(() => vi.restoreAllMocks());
it("searches regex metacharacters literally", async () => {
  const { user, token } = await createUser();
  await models.ContentModel.create({ title: "a(b[c", userId: user._id });
  const response = await api.get("/api/v1/content/search/" + encodeURIComponent("a(b[c"))
    .set("Authorization", token).timeout({ deadline: 1500 }).expect(200);
  expect(response.body.searchResults).toHaveLength(1);
});
it("rejects queries over 100 characters", async () => {
  const { token } = await createUser();
  await api.get("/api/v1/content/search/" + "x".repeat(101)).set("Authorization", token).expect(400);
});
it("returns JSON on database failure instead of hanging", async () => {
  const { token } = await createUser();
  vi.spyOn(models.ContentModel, "find").mockImplementationOnce(() => { throw new Error("Synthetic DB failure"); });
  const response = await api.get("/api/v1/content/search/test").set("Authorization", token)
    .timeout({ deadline: 1500 }).expect(500);
  expect(response.body.error.code).toBe("internal");
});
