import { expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
import { generateBoardSlug } from "../src/utils/utils.js";
import { boardsMigration } from "../src/migrations/002-boards.js";

it("generates 10,000 distinct URL-safe 128-bit board slugs", () => {
  const slugs = Array.from({ length: 10_000 }, () => generateBoardSlug());
  expect(slugs.every(slug => /^[A-Za-z0-9_-]{22}$/.test(slug))).toBe(true);
  expect(new Set(slugs).size).toBe(10_000);
});
it("keeps old-style links resolving and creates secure slugs only for new boards", async () => {
  const { user, token } = await createUser();
  await models.LinkModel.create({ userId: user._id, hash: "abcdefghij", share: true });
  await boardsMigration.up(mongoose.connection.db!);
  await api.get("/api/v1/brain/abcdefghij").expect(200);
  const existing = await api.post("/api/v1/brain/share").set("Authorization", token).send({ share: true }).expect(200);
  expect(existing.body.path).toBe("/brain/abcdefghij");
  const other = await createUser("other");
  const fresh = await api.post("/api/v1/brain/share").set("Authorization", other.token).send({ share: true }).expect(200);
  expect(fresh.body.path).toMatch(/^\/brain\/[A-Za-z0-9_-]{22}$/);
  await boardsMigration.down(mongoose.connection.db!);
});
it("reports duplicate hashes and refuses to alter them", async () => {
  const { user } = await createUser();
  const other = await createUser("other");
  await models.LinkModel.create([{ userId: user._id, hash: "same", share: true }, { userId: other.user._id, hash: "same", share: true }]);
  expect(await boardsMigration.plan(mongoose.connection.db!, "up")).toMatchObject({ blockingDuplicates: 1 });
  await expect(boardsMigration.up(mongoose.connection.db!)).rejects.toThrow("duplicate");
  expect(await models.LinkModel.countDocuments({ hash: "same" })).toBe(2);
});
