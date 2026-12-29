import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createContent, createUser, models } from "./helpers.js";
import { trailsMigration as migration } from "../src/migrations/016-trails.js";
import { migrations } from "../src/migrations/index.js";
import { runMigrations } from "../src/migrations/runner.js";

const db = () => mongoose.connection.db!;
const named = async () => (await db().collection("trails").indexes()).filter(index => index.name !== "_id_")
  .map(({ name, key, unique }) => ({ name, key, ...(unique ? { unique } : {}) }));
const expected = [
  { name: "trails_owner_recent", key: { userId: 1, updatedAt: -1 } }, { name: "trails_slug", key: { slug: 1 }, unique: true },
];
beforeEach(async () => { await migration.down(db()); await db().collection("migrations").deleteMany({}); });

it("is the last migration, and a dry run reports counts without writing", async () => {
  expect(migrations.at(-1)).toBe(migration);
  const lines: string[] = [];
  await runMigrations(db(), [migration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['016-trails up: {"indexesToCreate":2}']); expect(await named()).toEqual([]);
});
it("creates the indexes, can be repeated, and rolls back only the indexes", async () => {
  const { user } = await createUser(); await models.TrailModel.create({ userId: user._id, title: "kept", slug: "kept" });
  await migration.up(db()); await migration.up(db()); expect(await named()).toEqual(expected);
  expect(await migration.plan(db(), "up")).toEqual({ indexesToCreate: 0 }); expect(await migration.plan(db(), "down")).toEqual({ indexesToDrop: 2 });
  await expect(models.TrailModel.create({ userId: user._id, title: "other", slug: "kept" })).rejects.toMatchObject({ code: 11000 });
  await migration.down(db()); expect(await named()).toEqual([]); expect(await models.TrailModel.countDocuments()).toBe(1);
});
it("uses the same indexes as the model", async () => {
  await models.TrailModel.createIndexes(); expect(await named()).toEqual(expected);
});

it("removes a deleted item from its owner's trails only, without counting as an edit", async () => {
  const owner = await createUser(), other = await createUser("other");
  const [gone, kept] = [await createContent(owner.user._id), await createContent(owner.user._id)];
  const steps = [{ contentId: gone._id, note: "one" }, { contentId: kept._id, note: "two" }];
  const [mine, theirs] = await models.TrailModel.create([{ userId: owner.user._id, title: "Mine", slug: "mine", steps }, { userId: other.user._id, title: "Theirs", slug: "theirs", steps }]);
  await api.delete(`/api/v1/content/${gone._id}`).set("Authorization", other.token).expect(404);
  expect((await models.TrailModel.findById(mine!._id).lean())!.steps).toHaveLength(2);
  await api.delete(`/api/v1/content/${gone._id}`).set("Authorization", owner.token).expect(200);
  const after = (await models.TrailModel.findById(mine!._id).lean())!;
  expect(after.steps.map(step => step.note)).toEqual(["two"]); expect(after.updatedAt).toEqual(mine!.updatedAt);
  expect((await models.TrailModel.findById(theirs!._id).lean())!.steps).toHaveLength(2);
});
it("exports the caller's trails", async () => {
  const owner = await createUser(), other = await createUser("other"), item = await createContent(owner.user._id);
  await models.TrailModel.create([
    { userId: owner.user._id, title: "Mine", description: "About *bread*", slug: "mine", steps: [{ contentId: item._id, note: "Start here" }] },
    { userId: other.user._id, title: "Foreign trail", slug: "theirs" },
  ]);
  const { trails } = (await api.get("/api/v1/export").set("Authorization", owner.token).expect(200)).body;
  expect(trails).toEqual([{
    title: "Mine", description: "About *bread*", visibility: "private", path: "/t/mine", steps: [{ itemId: String(item._id), note: "Start here" }],
    createdAt: expect.any(String), updatedAt: expect.any(String), publishedAt: null,
  }]);
});
