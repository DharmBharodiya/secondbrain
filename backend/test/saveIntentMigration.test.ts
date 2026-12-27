import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { runMigrations } from "../src/migrations/runner.js";
import { migrations } from "../src/migrations/index.js";
import { saveIntentInboxMigration } from "../src/migrations/009-save-intent-inbox.js";
const db = () => mongoose.connection.db!;
const contents = () => models.ContentModel.collection;
const names = ["content_owner_triaged_created", "content_owner_intent_created"];
const old = new Date("2024-01-01T00:00:00Z"), recent = new Date();
const run = (action: "up" | "down", dryRun = false, log: (line: string) => void = () => {}) =>
  runMigrations(db(), [saveIntentInboxMigration], { action, dryRun, confirmDb: db().databaseName, logDatabase: false, log });
const all = () => contents().find().sort({ _id: 1 }).toArray();
const indexes = async () => (await contents().indexes()).filter(index => names.includes(index.name!));
beforeEach(async () => {
  await db().collection("migrations").deleteMany({});
  for (const index of await indexes()) await contents().dropIndex(index.name!);
});
async function seed() {
  const { user } = await createUser();
  // Raw inserts: legacy documents have none of the new fields.
  await contents().insertMany([
    { userId: user._id, title: "old", createdAt: old, updatedAt: old },
    { userId: user._id, title: "recent", createdAt: recent, updatedAt: old },
    { userId: user._id, title: "undated", updatedAt: old },
    { userId: user._id, title: "waiting", createdAt: recent, updatedAt: old, triagedAt: null, openCount: 0 },
    { userId: user._id, title: "opened", createdAt: old, updatedAt: old, triagedAt: recent, openCount: 4 },
  ]);
}
it("registers migration 009 after 008", () => {
  const ids = migrations.map(migration => migration.id);
  expect(ids.indexOf("009-save-intent-inbox")).toBe(ids.indexOf("008-enrichment-backfill") + 1);
});
it("dry run reports counts and writes nothing", async () => {
  await seed(); const before = await all(); const lines: string[] = [];
  await run("up", true, line => lines.push(line));
  expect(lines).toEqual(['009-save-intent-inbox up: {"itemsToTriage":3,"openCountsToSet":3,"indexesToCreate":2}']);
  expect(await all()).toEqual(before); expect(await indexes()).toEqual([]);
  expect(await db().collection("migrations").countDocuments()).toBe(0);
});
it("triages legacy items at their creation time and leaves new Inbox items waiting", async () => {
  await seed(); const before = await all(); await run("up"); const after = await all();
  expect(after).toEqual(before.map(item => "triagedAt" in item ? item
    : { ...item, triagedAt: item.createdAt ?? item._id.getTimestamp(), openCount: 0 }));
  expect(await saveIntentInboxMigration.plan(db(), "up")).toEqual({ itemsToTriage: 0, openCountsToSet: 0, indexesToCreate: 0 });
  await saveIntentInboxMigration.up(db()); expect(await all()).toEqual(after);
});
it("creates both indexes and rolls back only the indexes", async () => {
  await seed(); await run("up");
  expect(Object.fromEntries((await indexes()).map(index => [index.name, index.key]))).toEqual({
    content_owner_triaged_created: { userId: 1, triagedAt: 1, createdAt: -1 },
    content_owner_intent_created: { userId: 1, intent: 1, createdAt: -1 },
  });
  const migrated = await all();
  expect(await saveIntentInboxMigration.plan(db(), "down")).toEqual({ indexesToDrop: 2 });
  await run("down"); expect(await indexes()).toEqual([]); expect(await all()).toEqual(migrated);
});
