import { beforeEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { runMigrations } from "../src/migrations/runner.js";
import { migrations } from "../src/migrations/index.js";
import { canonicalUrlsMigration } from "../src/migrations/007-canonical-urls.js";
const db = () => mongoose.connection.db!;
const old = new Date("2024-01-01T00:00:00Z");
const run = (action: "up" | "down", dryRun = false, log: (line: string) => void = () => {}) =>
  runMigrations(db(), [canonicalUrlsMigration], { action, dryRun, confirmDb: db().databaseName, logDatabase: false, log });
const all = () => models.ContentModel.collection.find().sort({ _id: 1 }).toArray();
const index = async () => (await models.ContentModel.collection.indexes()).find(item => item.name === "content_owner_canonical");
beforeEach(async () => {
  await db().collection("migrations").deleteMany({});
  if (await index()) await models.ContentModel.collection.dropIndex("content_owner_canonical");
});
async function seed() {
  const { user } = await createUser();
  // Raw inserts: legacy documents predate the canonicalUrl schema default.
  await models.ContentModel.collection.insertMany([
    { userId: user._id, title: "absent", link: "https://youtu.be/dQw4w9WgXcQ?si=tracking", updatedAt: old },
    { userId: user._id, title: "empty", link: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&utm_source=x", canonicalUrl: "", updatedAt: old },
    { userId: user._id, title: "null", link: "https://Example.com/a#top", canonicalUrl: null, updatedAt: old },
    { userId: user._id, title: "existing", link: "https://example.com/b", canonicalUrl: "https://kept.example/", updatedAt: old },
    { userId: user._id, title: "invalid", link: "not a URL", updatedAt: old },
    { userId: user._id, title: "note", link: null, updatedAt: old },
    { userId: user._id, title: "blank", link: "", updatedAt: old },
  ]);
}
it("registers migration 007 after 006", () => {
  const ids = migrations.map(migration => migration.id);
  expect(ids.indexOf("007-canonical-urls")).toBe(ids.indexOf("006-jobs") + 1);
});
it("dry run reports counts only and writes nothing", async () => {
  await seed(); const before = await all(); const lines: string[] = [];
  await run("up", true, line => lines.push(line));
  expect(lines).toEqual(['007-canonical-urls up: {"itemsToBackfill":3,"invalidLinks":1,"indexesToCreate":1}']);
  expect(await all()).toEqual(before); expect(await index()).toBeUndefined();
  expect(await db().collection("migrations").countDocuments()).toBe(0);
});
it("sets only canonicalUrl, skipping existing values, notes and invalid links", async () => {
  await seed(); const before = await all();
  await run("up");
  const youtube = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  const expected: Record<string, string> = { absent: youtube, empty: youtube, null: "https://example.com/a" };
  expect(await all()).toEqual(before.map(item => item.title in expected ? { ...item, canonicalUrl: expected[item.title] } : item));
  expect(await canonicalUrlsMigration.plan(db(), "up")).toEqual({ itemsToBackfill: 0, invalidLinks: 1, indexesToCreate: 0 });
  const after = await all(); await canonicalUrlsMigration.up(db()); expect(await all()).toEqual(after);
});
it("creates a non-unique owner index and rolls back only the index", async () => {
  await seed(); await run("up");
  expect(await index()).toMatchObject({ key: { userId: 1, canonicalUrl: 1 } }); expect((await index())!.unique).toBeUndefined();
  const migrated = await all();
  expect(await canonicalUrlsMigration.plan(db(), "down")).toEqual({ indexesToDrop: 1 });
  await run("down");
  expect(await index()).toBeUndefined(); expect(await all()).toEqual(migrated);
});
