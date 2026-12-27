import { afterEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { models } from "./helpers.js";
import { enqueue, Worker } from "../src/jobs/queue.js";
import { jobsMigration } from "../src/migrations/006-jobs.js";

afterEach(() => vi.restoreAllMocks());
it("two workers atomically claim one due job only once", async () => {
  await enqueue("test", { value: 1 });
  const run = vi.fn(async () => {});
  const workers = [new Worker({ test: run }), new Worker({ test: run })];
  await Promise.all(workers.map(worker => worker.runOnce()));
  expect(run).toHaveBeenCalledOnce();
  expect(await models.JobModel.countDocuments({ status: "done" })).toBe(1);
});
it("dedupes active jobs, then releases the key on completion", async () => {
  const result = await Promise.all(Array.from({ length: 8 }, () => enqueue("test", {}, { dedupeKey: "one" })));
  expect(result.filter(Boolean)).toHaveLength(1);
  expect((await models.JobModel.findOne().lean())!.payload).toEqual({});
  const worker = new Worker({ test: async () => {} });
  await worker.runOnce();
  expect(await enqueue("test", {}, { dedupeKey: "one" })).toBeTruthy();
  expect(await models.JobModel.countDocuments()).toBe(2);
});
it("retries with exponential backoff/jitter and fails after maxAttempts", async () => {
  let now = new Date();
  await enqueue("test", {}, { runAt: now });
  const worker = new Worker({ test: async () => { throw new Error("private failure details"); } }, { now: () => now, random: () => 0.5 });
  for (let attempt = 1; attempt <= 5; attempt++) {
    await worker.runOnce();
    const job = await models.JobModel.findOne().lean();
    expect(job!.attempts).toBe(attempt);
    expect(job!.lastError).not.toContain("private failure");
    expect(job!.status).toBe(attempt === 5 ? "failed" : "queued");
    if (attempt < 5) {
      expect(job!.runAt.getTime() - now.getTime()).toBe(1000 * 2 ** (attempt - 1) * 1.125);
      expect(await worker.runOnce()).toBe(false);
      now = job!.runAt;
    }
  }
});
it("reclaims an expired lease but leaves a live lease and future job alone", async () => {
  const now = new Date();
  await models.JobModel.create([
    { type: "test", payload: {}, status: "running", lockedUntil: new Date(now.getTime() - 1) },
    { type: "test", payload: {}, status: "running", lockedUntil: new Date(now.getTime() + 60000) },
    { type: "test", payload: {}, runAt: new Date(now.getTime() + 60000) },
  ]);
  const run = vi.fn(async () => {});
  const worker = new Worker({ test: run });
  expect(await worker.runOnce()).toBe(true);
  expect(await worker.runOnce()).toBe(false);
  expect(run).toHaveBeenCalledOnce();
});
it("stops claims, waits for the in-flight handler, and has a bounded shutdown", async () => {
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  await enqueue("test", {});
  const worker = new Worker({ test: () => pending });
  const running = worker.runOnce();
  await vi.waitFor(async () => expect(await models.JobModel.countDocuments({ status: "running" })).toBe(1));
  expect(await worker.stop(5)).toBe(false);
  expect(await worker.runOnce()).toBe(false);
  finish(); await running;
  expect(await worker.stop(100)).toBe(true);
});
it("migration 006 creates queue, dedupe and done-only seven-day TTL indexes", async () => {
  const db = mongoose.connection.db!;
  await jobsMigration.up(db);
  const indexes = await models.JobModel.collection.indexes();
  expect(indexes).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: { status: 1, runAt: 1 } }),
    expect.objectContaining({ key: { lockedUntil: 1 } }),
    expect.objectContaining({ key: { dedupeKey: 1 }, unique: true, sparse: true }),
    expect.objectContaining({ key: { updatedAt: 1 }, expireAfterSeconds: 604800, partialFilterExpression: { status: "done" } }),
  ]));
  expect(await jobsMigration.plan(db, "up")).toEqual({ indexesToCreate: 0 });
  await jobsMigration.down(db);
  expect(await jobsMigration.plan(db, "up")).toEqual({ indexesToCreate: 4 });
  await jobsMigration.up(db);
});
it("accepts a key retained by a terminal record and dedupes a running job", async () => {
  await models.JobModel.create({ type: "test", payload: {}, status: "done", dedupeKey: "terminal" });
  expect(await enqueue("test", {}, { dedupeKey: "terminal" })).toBeTruthy();
  let finish!: () => void;
  const worker = new Worker({ test: () => new Promise<void>(resolve => { finish = resolve; }) });
  const running = worker.runOnce();
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  try { expect(await enqueue("test", {}, { dedupeKey: "terminal" })).toBeNull(); }
  finally { finish(); await running; }
});
it("a stale lease owner cannot acknowledge a replacement owner's claim", async () => {
  await enqueue("test", {}, { dedupeKey: "fenced" });
  let finish!: () => void;
  const worker = new Worker({ test: () => new Promise<void>(resolve => { finish = resolve; }) });
  const running = worker.runOnce();
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  await models.JobModel.updateOne({ status: "running" }, { $set: { leaseId: "replacement", lockedUntil: new Date(Date.now() + 60000) } });
  finish(); await running;
  expect(await models.JobModel.findOne()).toMatchObject({ status: "running", leaseId: "replacement", dedupeKey: "fenced" });
});
it("leaves jobs of an unknown type untouched for a worker that knows them", async () => {
  const past = new Date(Date.now() - 60000);
  await models.JobModel.create([
    { type: "future", payload: {}, runAt: past, dedupeKey: "future:1" },
    { type: "future", payload: {}, runAt: past, status: "running", lockedUntil: past, leaseId: "crashed" },
    { type: "test", payload: {} },
  ]);
  const future = () => models.JobModel.find({ type: "future" }).sort({ _id: 1 }).lean();
  const before = await future();
  const known = vi.fn(async () => {}), later = vi.fn(async () => {});
  const oldWorker = new Worker({ test: known });
  // Older unknown jobs do not hold up the ones this worker can run.
  expect(await oldWorker.runOnce()).toBe(true); expect(known).toHaveBeenCalledOnce();
  for (let i = 0; i < 6; i++) expect(await oldWorker.runOnce()).toBe(false);
  expect(await future()).toEqual(before);
  const newWorker = new Worker({ test: known, future: later });
  await newWorker.runOnce(); await newWorker.runOnce();
  expect(later).toHaveBeenCalledTimes(2);
  expect((await future()).map(job => [job.status, job.attempts])).toEqual([["done", 0], ["done", 0]]);
});
