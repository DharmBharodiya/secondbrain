import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { personalTokensMigration as migration } from "../src/migrations/017-personal-tokens.js";
import { migrations } from "../src/migrations/index.js";
import { runMigrations } from "../src/migrations/runner.js";

const db = () => mongoose.connection.db!;
const named = async () => (await db().collection("personal_tokens").indexes()).filter(index => index.name !== "_id_")
  .map(({ name, key, unique }) => ({ name, key, ...(unique ? { unique } : {}) }));
const expected = [{ name: "personal_tokens_hash", key: { tokenHash: 1 }, unique: true }, { name: "personal_tokens_owner", key: { userId: 1 } }];
beforeEach(async () => { await migration.down(db()); await db().collection("migrations").deleteMany({}); });

it("is registered after 016, and a dry run reports counts without writing", async () => {
  expect(migrations[16]).toBe(migration); expect(migrations[15]!.id).toBe("016-trails");
  const lines: string[] = [];
  await runMigrations(db(), [migration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['017-personal-tokens up: {"indexesToCreate":2}']); expect(await named()).toEqual([]);
});
it("creates the indexes, can be repeated, and rolls back only the indexes", async () => {
  const { user } = await createUser(); const row = { userId: user._id, name: "kept", tokenHash: "same", prefix: "arc_kept", scopes: ["read"], createdAt: new Date() };
  await models.PersonalTokenModel.create(row);
  await migration.up(db()); await migration.up(db()); expect(await named()).toEqual(expected);
  expect(await migration.plan(db(), "up")).toEqual({ indexesToCreate: 0 }); expect(await migration.plan(db(), "down")).toEqual({ indexesToDrop: 2 });
  await expect(models.PersonalTokenModel.create(row)).rejects.toMatchObject({ code: 11000 });
  await migration.down(db()); expect(await named()).toEqual([]); expect(await models.PersonalTokenModel.countDocuments()).toBe(1);
});
it("uses the same indexes as the model", async () => {
  await models.PersonalTokenModel.createIndexes(); expect(await named()).toEqual(expected);
});
