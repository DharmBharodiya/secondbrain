import { beforeEach, expect, it, vi, afterEach } from "vitest";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { createUser, models } from "./helpers.js";
import { runMigrations } from "../src/migrations/runner.js";
import { taglineMigration } from "../src/migrations/005-taglines.js";
import { migrations } from "../src/migrations/index.js";
const db = () => mongoose.connection.db!;
beforeEach(async () => { await db().collection("migrations").deleteMany({}); });
afterEach(() => vi.restoreAllMocks());
async function exposedUser() {
  const result = await createUser("synthetic-exposed-owner");
  await models.UserModel.updateOne({ _id: result.user._id }, { $set: { sharedQuote: result.password } });
  return result;
}
it("registers migration 005 after 004", () => {
  expect(migrations.find(migration => migration.id === "005-taglines")).toBe(taglineMigration);
  expect(taglineMigration.id).toBe("005-taglines");
});
it("dry-run reports only the matching count and writes neither users nor history", async () => {
  const { user, password } = await exposedUser();
  await createUser("synthetic-safe-owner");
  const before = await db().collection("users").find().toArray();
  const lines: string[] = [];
  await runMigrations(db(), [taglineMigration], { action: "up", dryRun: true, logDatabase: false, log: line => lines.push(line) });
  expect(lines).toEqual(['005-taglines up: {"clear":1}']);
  expect(lines.join(" ")).not.toContain(user.username);
  expect(lines.join(" ")).not.toContain(password);
  expect(await db().collection("users").find().toArray()).toEqual(before);
  expect(await db().collection("migrations").countDocuments()).toBe(0);
});
it("clears only password matches, preserves hashes/other profiles, and is idempotent", async () => {
  const exposed = await exposedUser();
  const safe = await createUser("synthetic-safe-owner");
  const empty = await createUser("synthetic-empty-owner");
  await models.UserModel.updateOne({ _id: empty.user._id }, { $set: { sharedQuote: "" } });
  const before = await db().collection("users").find().toArray();
  await runMigrations(db(), [taglineMigration], { action: "up", confirmDb: db().databaseName, log: () => {} });
  for (const previous of before) {
    const current = await db().collection("users").findOne({ _id: previous._id });
    expect(current).toEqual({ ...previous, ...(previous._id.equals(exposed.user._id) ? { sharedQuote: "" } : {}) });
  }
  expect((await models.UserModel.findById(safe.user._id))?.sharedQuote).toBe(safe.user.sharedQuote);
  await runMigrations(db(), [taglineMigration], { action: "up", confirmDb: db().databaseName, log: () => {} });
  expect(await db().collection("migrations").countDocuments()).toBe(1);
  expect(await taglineMigration.plan(db(), "up")).toEqual({ clear: 0 });
  // Rolling back must never re-publish the exposed credential or preserve a plaintext backup.
  await runMigrations(db(), [taglineMigration], { action: "down", confirmDb: db().databaseName, log: () => {} });
  expect((await models.UserModel.findById(exposed.user._id))?.sharedQuote).toBe("");
  expect(await taglineMigration.plan(db(), "down")).toEqual({ clear: 0 });
  expect((await db().listCollections().toArray()).some(c => c.name.startsWith("migration_005"))).toBe(false);
});
it("preserves a tagline changed concurrently after its password comparison", async () => {
  const { user } = await exposedUser();
  vi.spyOn(bcrypt, "compare").mockImplementationOnce(async () => {
    await models.UserModel.updateOne({ _id: user._id }, { $set: { sharedQuote: "New safe tagline" } });
    return true;
  });
  await taglineMigration.up(db());
  expect((await models.UserModel.findById(user._id))?.sharedQuote).toBe("New safe tagline");
});
it("checks legacy surrounding whitespace and skips unusable or absent hashes", async () => {
  const { user, password } = await exposedUser();
  await models.UserModel.updateOne({ _id: user._id }, { $set: { sharedQuote: `  ${password}  ` } });
  await db().collection("users").insertMany([
    { username: "legacy-malformed", password: "not-a-bcrypt-hash", sharedQuote: "Legacy tagline" },
    { username: "legacy-missing", sharedQuote: "Other tagline" },
  ]);
  expect(await taglineMigration.plan(db(), "up")).toEqual({ clear: 1 });
  await taglineMigration.up(db());
  expect((await models.UserModel.findById(user._id))?.sharedQuote).toBe("");
  expect((await models.UserModel.findOne({ username: "legacy-malformed" }))?.sharedQuote).toBe("Legacy tagline");
});
