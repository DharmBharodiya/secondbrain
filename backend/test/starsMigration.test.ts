import { expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createUser, createContent, models } from "./helpers.js";
import { starsMigration } from "../src/migrations/001-stars.js";

it("plans without writes, deduplicates pairs, removes orphan stars and rolls back", async () => {
  const db = mongoose.connection.db!;
  const { user } = await createUser();
  const content = await createContent(user._id);
  const pair = { userId: user._id, contentId: content._id };
  await models.StarModel.collection.insertMany([{ ...pair }, { ...pair }, { userId: user._id, contentId: new mongoose.Types.ObjectId() }]);
  expect(await starsMigration.plan(db, "up")).toMatchObject({ duplicates: 1, orphans: 1 });
  expect(await models.StarModel.countDocuments()).toBe(3);
  await starsMigration.up(db);
  expect(await models.StarModel.countDocuments()).toBe(1);
  await expect(models.StarModel.create(pair)).rejects.toMatchObject({ code: 11000 });
  await starsMigration.down(db);
  expect(await models.StarModel.countDocuments()).toBe(3);
});

it("concurrent toggles cannot create duplicate pairs", async () => {
  const { user, token } = await createUser();
  const content = await createContent(user._id);
  await starsMigration.up(mongoose.connection.db!);
  const responses = await Promise.all(Array.from({ length: 10 }, () => api.post(`/api/v1/star/${content._id}`).set("Authorization", token)));
  expect(responses.every(response => response.status === 200)).toBe(true);
  expect(await models.StarModel.countDocuments({ userId: user._id, contentId: content._id })).toBeLessThanOrEqual(1);
});
