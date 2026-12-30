import { afterEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models } from "./helpers.js";
import cloudinary from "../src/config/cloudinary.js";
import { sweepEnrichment } from "../src/jobs/enrichmentSweep.js";
import { Worker } from "../src/jobs/queue.js";
import { getLogger } from "../src/logger.js";
import { deleteAccount } from "../src/modules/account/deletion.js";
import { saveTurn } from "../src/modules/ask/conversations.js";
import { aiEnabledFor } from "../src/modules/search/aiSetting.js";

afterEach(() => vi.restoreAllMocks());
const phrase = "delete my account";
const oid = () => new mongoose.Types.ObjectId();
const backups = ["migration_001_stars_backup", "migration_004_assets_backup"];
const remove = (token: string, body: object = { password: "test-password", confirmation: phrase }) =>
  api.delete("/api/v1/user").set("Authorization", token).send(body);
const destroys = (result: () => Promise<unknown> = async () => ({ result: "ok" })) =>
  vi.spyOn(cloudinary.uploader, "destroy").mockReset().mockImplementation(result);
const jobs = () => models.JobModel.find({ type: "delete-account" }).lean();
// Runs the queued job as the server's worker would once the grace period is over.
const work = (minutes = 2) => new Worker({ "delete-account": deleteAccount }, { now: () => new Date(Date.now() + minutes * 60000) }).runOnce();

async function seed(name: string, items = 2) {
  const account = await createUser(name);
  const userId = account.user._id, id = String(userId);
  const contents = await models.ContentModel.insertMany(Array.from({ length: items }, (_, i) => ({
    userId, title: `${name} ${i}`, sharing: "public", ...(i < 2 ? { imagePublicId: `archive/${name}-${i}`, imageResourceType: "image" } : {}),
  })));
  await models.StarModel.create({ userId, contentId: contents[0]!._id });
  await models.LinkModel.create({ userId, hash: `${name}-board`, share: true });
  await models.EmbeddingModel.insertMany(contents.map(item => ({ userId, contentId: item._id, model: "test-embedding", dims: 3, inputHash: "x", vector: Buffer.alloc(12) })));
  await models.JobModel.create([
    { type: "embed-content", payload: { contentId: String(contents[0]!._id) } }, { type: "enrich-content", payload: { contentId: String(contents[1]!._id) }, status: "failed" },
    { type: "embed-library", payload: { userId: id } },
  ]);
  await saveTurn(userId, undefined, `${name} question`, "Answer [1]", [{ n: 1, itemId: contents[0]!._id, quote: name }]);
  await models.EchoDismissalModel.create({ userId, a: contents[0]!._id, b: contents[1]!._id, createdAt: new Date() });
  await models.RevisitDayModel.create({ userId, date: "2026-12-28", createdAt: new Date(), entries: [{ contentId: contents[0]!._id, reasonCode: "try_unopened", reasonText: name }] });
  await models.TrailModel.create({ userId, title: name, slug: `${name}-trail`, visibility: "public", steps: [{ contentId: contents[0]!._id, note: name }] });
  await models.PersonalTokenModel.create({ userId, name, tokenHash: name, prefix: "arc_test", scopes: ["read"], createdAt: new Date() });
  const db = mongoose.connection.db!;
  await db.collection(backups[0]!).insertOne({ userId, contentId: contents[0]!._id });
  await db.collection(backups[1]!).insertOne({ _id: contents[0]!._id, assignedId: `archive/${name}-0` });
  return { ...account, contents };
}
type Seeded = Awaited<ReturnType<typeof seed>>;
// Everything stored about one user, in every collection.
async function stored({ user, contents }: Seeded) {
  const userId = user._id, ids = contents.map(item => item._id);
  const own = { $or: [{ userId }, { contentId: { $in: ids } }] };
  const db = mongoose.connection.db!;
  return {
    users: await models.UserModel.countDocuments({ _id: userId }), contents: await models.ContentModel.countDocuments({ userId }),
    stars: await models.StarModel.countDocuments(own), comments: await models.CommentModel.countDocuments({ userId }),
    boards: await models.LinkModel.countDocuments({ userId }), embeddings: await models.EmbeddingModel.countDocuments(own),
    conversations: await models.ConversationModel.countDocuments({ userId }), dismissals: await models.EchoDismissalModel.countDocuments({ userId }),
    revisitDays: await models.RevisitDayModel.countDocuments({ userId }), trails: await models.TrailModel.countDocuments({ userId }), tokens: await models.PersonalTokenModel.countDocuments({ userId }),
    jobs: await models.JobModel.countDocuments({ type: { $ne: "delete-account" }, $or: [{ "payload.userId": String(userId) }, { "payload.contentId": { $in: ids.map(String) } }] }),
    starBackups: await db.collection(backups[0]!).countDocuments(own), assetBackups: await db.collection(backups[1]!).countDocuments({ _id: { $in: ids } }),
  };
}
const nothing = { users: 0, contents: 0, stars: 0, comments: 0, boards: 0, embeddings: 0, conversations: 0, dismissals: 0, revisitDays: 0, trails: 0, tokens: 0, jobs: 0, starBackups: 0, assetBackups: 0 };
const mark = (userId: unknown) => models.UserModel.updateOne({ _id: userId }, { deletedAt: new Date() });

it.each([
  ["a wrong password", { password: "wrong-password", confirmation: phrase }, 403, "wrong_password"],
  ["a wrong phrase", { password: "test-password", confirmation: "Delete my account!" }, 400, "confirmation_mismatch"],
  ["no phrase", { password: "test-password" }, 400, "validation"],
  ["no password", { confirmation: phrase }, 400, "validation"],
  ["a password that is not text", { password: { $ne: "" }, confirmation: phrase }, 400, "validation"],
])("rejects %s and changes nothing", async (_name, body, status, code) => {
  const { user, token } = await createUser();
  const response = await remove(token, body).expect(status);
  expect(response.body.error.code).toBe(code);
  const saved = (await models.UserModel.findById(user._id).lean())!;
  expect(saved.deletedAt).toBeUndefined(); expect(saved.tokenVersion).toBe(0);
  expect(await jobs()).toEqual([]);
  await api.get("/api/v1/user").set("Authorization", token).expect(200);
});
it("requires a session and limits attempts to five per user in 15 minutes", async () => {
  await api.delete("/api/v1/user").send({ password: "test-password", confirmation: phrase }).expect(401);
  const { token } = await createUser(); const other = await createUser("other");
  for (let i = 0; i < 5; i++) await remove(token, { password: "wrong-password", confirmation: phrase }).expect(403);
  expect((await remove(token).expect(429)).body.error.code).toBe("rate_limited");
  await remove(other.token).expect(202);
});
it("ends every session, blocks sign-in and reserves the username at once, until the job completes", async () => {
  const { user, token, password } = await seed("owner"); destroys();
  const signin = () => api.post("/api/v1/signin").send({ username: "owner", password });
  const second = (await signin().expect(200)).body.token as string;
  await remove(token).expect(202);
  for (const session of [token, second]) await api.get("/api/v1/user").set("Authorization", session).expect(401);
  const saved = (await models.UserModel.findById(user._id).lean())!;
  expect(saved.deletedAt).toBeInstanceOf(Date); expect(saved.tokenVersion).toBe(1);
  expect((await signin().expect(401)).body).toEqual({ message: "Invalid credentials" });
  expect(await aiEnabledFor(user._id)).toBe(false);
  const signup = () => api.post("/api/v1/signup").send({ username: "owner", password: "another-password" });
  await signup().expect(400);
  expect(await work(0)).toBe(false); // Still inside the grace period.
  expect(await work()).toBe(true);
  await signup().expect(201);
});
it("makes the public board and its comments unavailable at once", async () => {
  const { token } = await seed("owner"); const other = await seed("other");
  await api.get("/api/v1/brain/owner-board").expect(200); await api.get("/api/v1/comments/owner-board").expect(200);
  await remove(token).expect(202);
  await api.get("/api/v1/brain/owner-board").expect(404); await api.get("/api/v1/comments/owner-board").expect(404);
  await api.post("/api/v1/comments/owner-board").set("Authorization", other.token).send({ comment: "Hello" }).expect(404);
  await models.LinkModel.updateOne({ hash: "owner-board" }, { share: false });
  await api.get("/api/v1/brain/owner-board").expect(404);
  await api.get("/api/v1/brain/other-board").expect(200);
});
it("deletes everything of that user in every collection, and nothing of anyone else's except comments on the deleted board", async () => {
  const owner = await seed("owner", 205); const other = await seed("other"); const destroy = destroys();
  // Each has starred the other's item and commented on both boards.
  await models.StarModel.create([{ userId: other.user._id, contentId: owner.contents[150]!._id }, { userId: owner.user._id, contentId: other.contents[1]!._id }]);
  await models.CommentModel.create([owner, other].flatMap(({ user }) => ["owner-board", "other-board"].map(shareId => ({ userId: user._id, shareId, comment: "Hi" }))));
  expect(Object.values(await stored(owner)).every(count => count > 0)).toBe(true);
  await remove(owner.token).expect(202);
  expect(await work()).toBe(true);
  expect(await stored(owner)).toEqual(nothing);
  expect(await stored(other)).toEqual({ users: 1, contents: 2, stars: 1, comments: 1, boards: 1, embeddings: 2, conversations: 1, dismissals: 1, revisitDays: 1, trails: 1, tokens: 1, jobs: 3, starBackups: 1, assetBackups: 1 });
  expect((await models.CommentModel.find().lean()).map(comment => comment.shareId)).toEqual(["other-board"]);
  expect(destroy.mock.calls.map(([id]) => id).sort()).toEqual(["archive/owner-0", "archive/owner-1"]);
  expect(await jobs()).toEqual([expect.objectContaining({ status: "done", payload: { userId: String(owner.user._id) } })]);
  await api.get("/api/v1/user").set("Authorization", other.token).expect(200);
});
it("finishes after a failure part-way, and is safe to run again", async () => {
  const owner = await seed("owner"); const other = await seed("other"); const destroy = destroys();
  await remove(owner.token).expect(202);
  vi.spyOn(models.CommentModel, "deleteMany").mockRejectedValueOnce(new Error("Synthetic database failure"));
  await work();
  expect((await jobs())[0]).toMatchObject({ status: "queued", attempts: 1 });
  expect(await models.UserModel.countDocuments({ username: "owner" })).toBe(1);
  await work(5);
  expect(await stored(owner)).toEqual(nothing);
  expect(destroy).toHaveBeenCalledTimes(2);
  const before = await stored(other);
  await deleteAccount({ userId: String(owner.user._id) });
  expect(await stored(other)).toEqual(before); expect(destroy).toHaveBeenCalledTimes(2);
});
it.each([["rejects", async () => { throw new Error("Synthetic provider failure"); }], ["does not confirm", async () => ({ result: "error" })]])(
  "logs the asset and still deletes the account when Cloudinary %s", async (_name, result) => {
    const owner = await seed("owner"); const destroy = destroys(result);
    const log = vi.spyOn(getLogger(), "error").mockImplementation(() => {});
    await remove(owner.token).expect(202); await work();
    expect(await stored(owner)).toEqual(nothing); expect((await jobs())[0]!.status).toBe("done");
    expect(destroy).toHaveBeenCalledTimes(2);
    expect(log.mock.calls.map(([fields]) => (fields as unknown as { publicId: string }).publicId).sort()).toEqual(["archive/owner-0", "archive/owner-1"]);
  });
it("removes a conversation saved by an answer that finished after the account was deleted", async () => {
  const owner = await seed("owner"); const other = await seed("other"); destroys();
  await remove(owner.token).expect(202); await work();
  await saveTurn(owner.user._id, undefined, "late question", "Late answer", []);
  await sweepEnrichment({});
  expect(await stored(owner)).toEqual(nothing); expect((await stored(other)).conversations).toBe(1);
});
it("refuses to delete an account that was not marked, and rejects a malformed job", async () => {
  const owner = await seed("owner"); const before = await stored(owner); const destroy = destroys();
  await expect(deleteAccount({ userId: String(owner.user._id) })).rejects.toThrow("not marked");
  await expect(deleteAccount({ userId: "invalid" })).rejects.toThrow("Invalid"); await expect(deleteAccount({})).rejects.toThrow("Invalid");
  expect(await stored(owner)).toEqual(before); expect(destroy).not.toHaveBeenCalled();
});
it("closes the account even if the job cannot be queued, and the sweep queues it", async () => {
  const owner = await seed("owner"); await seed("other"); destroys();
  vi.spyOn(getLogger(), "error").mockImplementation(() => {});
  vi.spyOn(models.JobModel, "create").mockRejectedValueOnce(new Error("Synthetic queue failure"));
  await remove(owner.token).expect(202);
  await api.get("/api/v1/user").set("Authorization", owner.token).expect(401);
  expect(await jobs()).toEqual([]);
  await sweepEnrichment({}); await sweepEnrichment({});
  expect((await jobs()).map(job => job.payload)).toEqual([{ userId: String(owner.user._id) }]);
  await work(); expect(await stored(owner)).toEqual(nothing);
});
it("starts again from the sweep after using up its attempts, and clears the failed job", async () => {
  const { user } = await createUser(); await mark(user._id);
  await models.JobModel.create({ type: "delete-account", payload: { userId: String(user._id) }, status: "failed", attempts: 5 });
  await models.JobModel.create({ type: "delete-account", payload: { userId: String(oid()) }, status: "failed" });
  await sweepEnrichment({}); await work();
  expect(await models.UserModel.countDocuments()).toBe(0);
  expect((await jobs()).map(job => [job.status, job.payload.userId === String(user._id)]).sort()).toEqual([["done", true], ["failed", false]]);
});
