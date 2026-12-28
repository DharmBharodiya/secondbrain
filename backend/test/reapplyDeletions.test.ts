import { afterEach, beforeEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
import cloudinary from "../src/config/cloudinary.js";
import { sweepEnrichment } from "../src/jobs/enrichmentSweep.js";
import { Worker } from "../src/jobs/queue.js";
import { getLogger } from "../src/logger.js";
import { accountDeletionsMigration } from "../src/migrations/012-account-deletions.js";
import { deleteAccount } from "../src/modules/account/deletion.js";
import { saveTurn } from "../src/modules/ask/conversations.js";

const originalArgs = process.argv, originalExit = process.exitCode;
const databaseName = () => mongoose.connection.db!.databaseName;
let output: string[];
beforeEach(() => {
  vi.resetModules(); output = [];
  for (const method of ["log", "error"] as const) vi.spyOn(console, method).mockImplementation((line: string) => { output.push(line); });
  vi.spyOn(cloudinary.uploader, "destroy").mockResolvedValue({ result: "not found" });
});
afterEach(() => { process.argv = originalArgs; process.exitCode = originalExit; vi.unstubAllEnvs(); vi.doUnmock("mongoose"); vi.restoreAllMocks(); });
// Runs the real script, on the test connection.
async function run(...args: string[]) {
  const connect = vi.fn(async () => {});
  vi.doMock("mongoose", () => ({ default: { connect, disconnect: async () => {}, connection: mongoose.connection } }));
  vi.stubEnv("MONGODB_URI", `mongodb://synthetic-user:synthetic-password@127.0.0.1/${databaseName()}`);
  process.argv = ["node", "reapply-deletions.ts", ...args]; process.exitCode = 0; output = [];
  vi.resetModules();
  await import("../scripts/reapply-deletions.js");
  expect(output.join("\n")).not.toMatch(/synthetic-|mongodb:\/\//);
  return { connect, code: process.exitCode, text: output.join("\n") };
}
const work = () => new Worker({ "delete-account": deleteAccount }, { now: () => new Date(Date.now() + 120000) }).runOnce();
const request = (token: string) => api.delete("/api/v1/user").set("Authorization", token).send({ password: "test-password", confirmation: "delete my account" }).expect(202);
async function account(name: string) {
  const created = await createUser(name);
  await models.ContentModel.create({ userId: created.user._id, title: name, sharing: "public" });
  await models.LinkModel.create({ userId: created.user._id, hash: `${name}-board`, share: true });
  await saveTurn(created.user._id, undefined, `${name} question`, "Answer", []);
  return created;
}
// Deletes an account completely, then puts back what a backup would have held.
async function deletedAndRestored(name: string) {
  const created = await account(name), userId = created.user._id;
  const db = mongoose.connection.db!;
  const saved = await Promise.all([["users", { _id: userId }], ["contents", { userId }], ["links", { userId }], ["conversations", { userId }]].map(async ([collection, filter]) =>
    ({ collection: collection as string, rows: await db.collection(collection as string).find(filter as object).toArray() })));
  await request(created.token); await work();
  expect(await models.UserModel.countDocuments({ _id: userId })).toBe(0);
  expect(saved.map(({ rows }) => rows.length)).toEqual([1, 1, 1, 1]);
  for (const { collection, rows } of saved) await db.collection(collection).insertMany(rows);
  return created;
}

it("logs only the user ID and date when deletion is requested, and keeps the entry afterwards", async () => {
  const { user, token } = await account("owner"); await account("other");
  await request(token);
  const logged = await models.AccountDeletionModel.find().lean();
  expect(logged).toEqual([{ _id: expect.anything(), userId: user._id, deletedAt: (await models.UserModel.findById(user._id).lean())!.deletedAt }]);
  await work();
  expect(await models.UserModel.countDocuments({ _id: user._id })).toBe(0);
  expect(await models.AccountDeletionModel.find().lean()).toEqual(logged);
});
it("lets the job log a deletion that the request could not, before removing anything", async () => {
  const { user, token } = await account("owner"); vi.spyOn(getLogger(), "error").mockImplementation(() => {});
  const update = vi.spyOn(models.AccountDeletionModel, "updateOne");
  const fail = () => update.mockRejectedValueOnce(new Error("Synthetic database failure"));
  fail(); await request(token); expect(await models.AccountDeletionModel.countDocuments()).toBe(0);
  fail(); await expect(deleteAccount({ userId: String(user._id) })).rejects.toThrow();
  expect(await models.ContentModel.countDocuments({ userId: user._id })).toBe(1);
  await deleteAccount({ userId: String(user._id) });
  expect((await models.AccountDeletionModel.find().lean()).map(entry => String(entry.userId))).toEqual([String(user._id)]);
});
it("only reports by default", async () => {
  const { user, token } = await deletedAndRestored("owner");
  const { code, text, connect } = await run();
  expect(code).toBe(0); expect(connect).toHaveBeenCalledOnce();
  expect(text).toContain(`Would close account ${user._id}`); expect(text).toContain('{"entries":1,"found":1,"open":1,"closed":0}'); expect(text).toContain("Dry run");
  await api.get("/api/v1/user").set("Authorization", token).expect(200);
});
it("closes restored accounts at once, and the API then deletes their data, leaving others alone", async () => {
  const { user, token } = await deletedAndRestored("owner"); const other = await account("other");
  const { code, text } = await run("--confirm-db", databaseName());
  expect(code).toBe(0); expect(text).toContain('"closed":1');
  await api.get("/api/v1/user").set("Authorization", token).expect(401); await api.get("/api/v1/brain/owner-board").expect(404);
  expect((await run("--confirm-db", databaseName())).text).toContain('{"entries":1,"found":1,"open":0,"closed":0}');
  // Checked before the worker runs, so this shows that the job, not the orphan sweep, removes them.
  await sweepEnrichment({}); expect(await models.ConversationModel.countDocuments()).toBe(2); await work();
  expect((await models.ConversationModel.find().lean()).map(row => row.title)).toEqual(["other question"]);
  for (const model of [models.UserModel, models.ContentModel, models.LinkModel]) expect(await (model as typeof models.UserModel).countDocuments()).toBe(1);
  expect(await models.UserModel.countDocuments({ _id: user._id })).toBe(0);
  await api.get("/api/v1/user").set("Authorization", other.token).expect(200);
  expect((await run()).text).toContain('{"entries":1,"found":0,"open":0,"closed":0}');
});
it.each([[["--confirm-db", "wrong"]], [["--confirm-db"]], [["--write"]]])("refuses %j before connecting", async args => {
  const { code, connect, text } = await run(...args);
  expect(code).toBe(1); expect(connect).not.toHaveBeenCalled(); expect(text).toContain("--confirm-db");
});
it("stops without changes when an import lost the ID types", async () => {
  const { user, token } = await deletedAndRestored("owner");
  await models.AccountDeletionModel.collection.insertOne({ userId: String(user._id), deletedAt: new Date() });
  const { code, text } = await run("--confirm-db", databaseName());
  expect(code).toBe(1); expect(text).toContain("wrong type");
  await api.get("/api/v1/user").set("Authorization", token).expect(200);
});
it("012 creates and drops the 60-day TTL index and keeps the entries", async () => {
  const db = mongoose.connection.db!, collection = models.AccountDeletionModel.collection;
  await models.AccountDeletionModel.create({ userId: new mongoose.Types.ObjectId(), deletedAt: new Date() });
  expect(await accountDeletionsMigration.plan(db, "down")).toEqual({ indexesToDrop: 1 });
  await accountDeletionsMigration.down(db); expect(await accountDeletionsMigration.plan(db, "up")).toEqual({ indexesToCreate: 1 });
  await accountDeletionsMigration.up(db); await accountDeletionsMigration.up(db);
  expect(await collection.indexes()).toContainEqual(expect.objectContaining({ key: { deletedAt: 1 }, name: "account_deletions_ttl", expireAfterSeconds: 5184000 }));
  expect(await collection.countDocuments()).toBe(1);
});
