import { expect, it } from "vitest";
import mongoose from "mongoose";
import { models } from "./helpers.js";
import { runMigrations, type Migration } from "../src/migrations/runner.js";

it("reports plans without writing and requires the exact database name before up/down", async () => {
  const db = mongoose.connection.db!;
  await db.collection("migrations").deleteMany({});
  const migration: Migration = {
    id: "test-runner",
    plan: async () => ({ documents: 1 }),
    up: async db => { await db.collection("runner_probe").insertOne({ value: 1 }); },
    down: async db => { await db.collection("runner_probe").deleteMany({}); },
  };
  const output: string[] = [];
  const options = { log: (line: string) => output.push(line) };
  await runMigrations(db, [migration], { ...options, action: "up", dryRun: true });
  expect(await db.collection("runner_probe").countDocuments()).toBe(0);
  expect(await db.collection("migrations").countDocuments()).toBe(0);
  expect(output.join(" ")).toContain(db.databaseName);
  expect(output.join(" ")).toContain('"documents":1');
  await expect(runMigrations(db, [migration], { action: "up", confirmDb: "wrong" })).rejects.toThrow("--confirm-db");
  await runMigrations(db, [migration], { action: "up", confirmDb: db.databaseName });
  await runMigrations(db, [migration], { action: "up", confirmDb: db.databaseName });
  expect(await db.collection("runner_probe").countDocuments()).toBe(1);
  expect(await db.collection("migrations").countDocuments()).toBe(1);
  await expect(runMigrations(db, [migration], { action: "down" })).rejects.toThrow("--confirm-db");
  await runMigrations(db, [migration], { action: "down", confirmDb: db.databaseName });
  expect(await db.collection("runner_probe").countDocuments()).toBe(0);
  expect(await db.collection("migrations").countDocuments()).toBe(0);
  expect(models.ContentModel.db).toBe(mongoose.connection);
});
