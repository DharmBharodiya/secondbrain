import { expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
it("downloads all caller data with no foreign records or secret fields", async () => {
  const { user, token } = await createUser();
  const other = await createUser("other");
  const contents = await models.ContentModel.insertMany(Array.from({ length: 52 }, (_, i) => ({ userId: user._id, title: `Owned ${i}`, sharing: "private" })));
  const foreign = await models.ContentModel.create({ userId: other.user._id, title: "Foreign private content" });
  await models.StarModel.create([
    { userId: user._id, contentId: contents[0]!._id }, { userId: user._id, contentId: foreign._id },
    { userId: user._id, contentId: new mongoose.Types.ObjectId() }, { userId: other.user._id, contentId: foreign._id },
  ]);
  await models.LinkModel.create([{ userId: user._id, hash: "my-board", share: false }, { userId: other.user._id, hash: "foreign-board", share: true }]);
  const response = await api.get("/api/v1/export").set("Authorization", token).expect(200);
  expect(response.headers["content-disposition"]).toMatch(/attachment; filename="archive-export-\d{4}-\d{2}-\d{2}\.json"/);
  expect(response.headers["cache-control"]).toBe("no-store");
  expect(response.body.profile).toEqual({ username: user.username, sharedQuote: user.sharedQuote, aiFeaturesEnabled: true, revisitEnabled: true, revisitPerDay: 5, timeZone: null });
  await models.UserModel.updateOne({ _id: user._id }, { aiFeaturesEnabled: false });
  expect((await api.get("/api/v1/export").set("Authorization", token).expect(200)).body.profile.aiFeaturesEnabled).toBe(false);
  expect(response.body.contents).toHaveLength(52);
  expect(response.body.starredItemIds).toEqual([contents[0]!._id.toString()]);
  expect(response.body.board).toEqual({ enabled: false, path: "/brain/my-board" });
  const text = JSON.stringify(response.body);
  for (const value of ["password", "tokenVersion", "userId", "foreign-board", "Foreign private content"]) expect(text).not.toContain(value);
  expect(text).not.toContain(token);
});
it("requires login and limits exports to five per hour per user", async () => {
  await api.get("/api/v1/export").expect(401);
  const { token } = await createUser();
  for (let i = 0; i < 5; i++) await api.get("/api/v1/export").set("Authorization", token).expect(200);
  const blocked = await api.get("/api/v1/export").set("Authorization", token).expect(429);
  expect(blocked.body.error.code).toBe("rate_limited");
  const other = await createUser("other");
  const empty = await api.get("/api/v1/export").set("Authorization", other.token).expect(200);
  expect(empty.body.contents).toEqual([]);
  expect(empty.body.board).toEqual({ enabled: false, path: null });
});
