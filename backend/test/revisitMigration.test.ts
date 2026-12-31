import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
import { revisitMigration as migration } from "../src/migrations/015-revisit.js";
import { migrations } from "../src/migrations/index.js";
import { runMigrations } from "../src/migrations/runner.js";

const db = () => mongoose.connection.db!;
const named = async () => (await Promise.all(["contents", "revisit_days"].map(name => db().collection(name).indexes()))).flat()
  .filter(index => /revisit|archived/.test(index.name!)).map(({ name, key, unique, expireAfterSeconds }) => ({ name, key, ...(unique ? { unique } : {}), ...(expireAfterSeconds ? { expireAfterSeconds } : {}) }));
const expected = [
  { name: "content_owner_next_revisit", key: { userId: 1, nextRevisitAt: 1 } }, { name: "content_owner_archived", key: { userId: 1, archivedAt: 1 } },
  { name: "revisit_days_owner_date", key: { userId: 1, date: 1 }, unique: true }, { name: "revisit_days_ttl", key: { createdAt: 1 }, expireAfterSeconds: 604800 },
];
beforeEach(async () => { await migration.down(db()); await db().collection("migrations").deleteMany({}); });

it("is registered before trails, and a dry run reports counts without writing", async () => {
  expect(migrations.slice(14, 16).map(item => item.id)).toEqual([migration.id, "016-trails"]);
  const lines: string[] = [];
  await runMigrations(db(), [migration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['015-revisit up: {"indexesToCreate":4}']); expect(await named()).toEqual([]);
});
it("creates the indexes, can be repeated, and rolls back only the indexes", async () => {
  const { user } = await createUser(); const at = new Date();
  await models.ContentModel.create({ userId: user._id, title: "kept", archivedAt: at });
  await migration.up(db()); await migration.up(db()); expect(await named()).toEqual(expected);
  expect(await migration.plan(db(), "up")).toEqual({ indexesToCreate: 0 }); expect(await migration.plan(db(), "down")).toEqual({ indexesToDrop: 4 });
  await migration.down(db()); expect(await named()).toEqual([]);
  expect((await models.ContentModel.findOne().lean())!.archivedAt).toEqual(at);
});
it("uses the same indexes as the revisit_days model", async () => {
  await models.RevisitDayModel.createIndexes(); expect(await named()).toEqual(expected.slice(2));
});
it("reads accounts without settings as the defaults, and saves valid settings only", async () => {
  const { user, token } = await createUser();
  await models.UserModel.collection.updateOne({ _id: user._id }, { $unset: { revisitEnabled: "", revisitPerDay: "", timeZone: "" } });
  const settings = async () => (await api.get("/api/v1/user").set("Authorization", token).expect(200)).body.user;
  const save = (body: object) => api.put("/api/v1/user/revisit").set("Authorization", token).send(body);
  expect(await settings()).toMatchObject({ revisitEnabled: true, revisitPerDay: 5, timeZone: null });
  await save({ timeZone: "Asia/Kolkata" }).expect(200); await save({ revisitEnabled: false, revisitPerDay: 7 }).expect(200);
  expect(await settings()).toMatchObject({ revisitEnabled: false, revisitPerDay: 7, timeZone: "Asia/Kolkata" });
  for (const body of [{}, { revisitPerDay: 4 }, { revisitPerDay: "5" }, { revisitEnabled: "yes" }, { timeZone: "Mars/Olympus" }, { timeZone: "+05:30" }, { timeZone: null }]) await save(body).expect(400);
  expect(await settings()).toMatchObject({ revisitEnabled: false, revisitPerDay: 7, timeZone: "Asia/Kolkata" });
  await api.put("/api/v1/user/revisit").send({ revisitEnabled: true }).expect(401);
});
