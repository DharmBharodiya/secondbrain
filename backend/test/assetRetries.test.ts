import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
import cloudinary from "../src/config/cloudinary.js";
import { sweepEnrichment } from "../src/jobs/enrichmentSweep.js";
import { Worker } from "../src/jobs/queue.js";
import { getLogger } from "../src/logger.js";
import { deleteAccount } from "../src/modules/account/deletion.js";
import { deleteAsset, retryAssetDeletion } from "../src/utils/assets.js";

const minute = 60000, day = 24 * 60 * minute;
const destroy = vi.spyOn(cloudinary.uploader, "destroy");
let log: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  destroy.mockReset().mockRejectedValue(new Error("Synthetic provider failure"));
  log = vi.spyOn(getLogger(), "error").mockImplementation(() => {});
});
afterEach(() => { log.mockRestore(); vi.restoreAllMocks(); });
const events = () => log.mock.calls.map(([fields]: unknown[]) => (fields as { event: string }).event);
const records = () => models.AssetDeletionModel.find().lean();
const jobs = () => models.JobModel.find({ type: "delete-asset" }).lean();
const workerAt = (now: () => Date) => new Worker({ "delete-asset": payload => retryAssetDeletion(payload, now()) }, { now, random: () => 0 });
async function image(name = "owner") {
  const account = await createUser(name);
  const content = await models.ContentModel.create({ userId: account.user._id, title: "Image", imagePublicId: `archive/${name}`, imageResourceType: "image" });
  return { ...account, content };
}

it("records a failed deletion of one item, and removes the record once a retry succeeds", async () => {
  const { token, content } = await image();
  await api.delete(`/api/v1/content/${content._id}`).set("Authorization", token).expect(200);
  expect(await records()).toEqual([expect.objectContaining({ _id: "image:archive/owner", publicId: "archive/owner", resourceType: "image", status: "pending", attempts: 1 })]);
  const [job] = await jobs();
  expect(job!.payload).toEqual({ assetDeletionId: "image:archive/owner" });
  expect(await workerAt(() => new Date()).runOnce()).toBe(false); // Not due yet.
  destroy.mockResolvedValue({ result: "ok" });
  await workerAt(() => job!.runAt).runOnce();
  expect(destroy).toHaveBeenLastCalledWith("archive/owner", { resource_type: "image", invalidate: true });
  expect(await records()).toEqual([]); expect((await jobs())[0]!.status).toBe("done");
});
it("records nothing when the asset is deleted or was already gone", async () => {
  for (const result of ["ok", "not found"]) { destroy.mockResolvedValueOnce({ result }); expect(await deleteAsset("archive/gone")).toBe(true); }
  expect(await records()).toEqual([]); expect(await jobs()).toEqual([]);
});
it("backs off exponentially up to a day, then marks the record failed after seven days and logs it", async () => {
  await deleteAsset("archive/stuck");
  const start = (await records())[0]!.firstFailedAt.getTime();
  let now = (await jobs())[0]!.runAt;
  const waits = [now.getTime() - start];
  const worker = workerAt(() => now);
  for (;;) {
    await worker.runOnce();
    const job = (await jobs())[0]!;
    if (job.status !== "queued") break;
    expect(job.attempts).toBe(0); // The job's own limit of five attempts does not apply.
    expect(events()).not.toContain("asset_deletion_abandoned");
    waits.push(job.runAt.getTime() - now.getTime()); now = job.runAt;
  }
  expect(waits.slice(0, 10).map(wait => wait / minute)).toEqual([5, 10, 20, 40, 80, 160, 320, 640, 1280, 1440]);
  expect(Math.max(...waits)).toBe(day); expect(now.getTime() - start).toBe(7 * day);
  expect(await records()).toEqual([expect.objectContaining({ status: "failed", attempts: waits.length + 1 })]);
  expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ event: "asset_deletion_abandoned", publicId: "archive/stuck" }), expect.any(String));
  const calls = destroy.mock.calls.length;
  await sweepEnrichment({}, new Date(now.getTime() + day)); await retryAssetDeletion({ assetDeletionId: "image:archive/stuck" });
  expect(destroy).toHaveBeenCalledTimes(calls); expect(await jobs()).toHaveLength(1);
});
it("lets the sweep queue a record whose job could not be created, once", async () => {
  vi.spyOn(models.JobModel, "create").mockRejectedValueOnce(new Error("Synthetic queue failure"));
  expect(await deleteAsset("archive/lost")).toBe(true);
  expect(events()).toContain("asset_retry_not_scheduled"); expect(await jobs()).toEqual([]);
  await sweepEnrichment({}); expect(await jobs()).toEqual([]); // Not overdue yet.
  const overdue = new Date(Date.now() + 10 * minute);
  await sweepEnrichment({}, overdue); await sweepEnrichment({}, overdue);
  expect((await jobs()).map(job => job.payload)).toEqual([{ assetDeletionId: "image:archive/lost" }]);
});
it("still deletes the item when the failure cannot be recorded, and logs the asset", async () => {
  const { token, content } = await image();
  vi.spyOn(models.AssetDeletionModel, "updateOne").mockRejectedValueOnce(new Error("Synthetic database failure"));
  await api.delete(`/api/v1/content/${content._id}`).set("Authorization", token).expect(200);
  expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ event: "asset_cleanup_not_recorded", publicId: "archive/owner" }), expect.any(String));
});
it("finishes deleting an account and leaves only the image ID to retry", async () => {
  const { user } = await image(); const payload = { userId: String(user._id) };
  await models.UserModel.updateOne({ _id: user._id }, { deletedAt: new Date() });
  // While the ID cannot be recorded, the item that holds it is kept.
  vi.spyOn(models.AssetDeletionModel, "updateOne").mockRejectedValueOnce(new Error("Synthetic database failure"));
  await expect(deleteAccount(payload)).rejects.toThrow("Unable to record");
  expect(await models.ContentModel.countDocuments()).toBe(1);
  await deleteAccount(payload);
  expect(await models.UserModel.countDocuments()).toBe(0); expect(await models.ContentModel.countDocuments()).toBe(0);
  const [record] = await records();
  expect(record!.publicId).toBe("archive/owner"); expect(JSON.stringify([record, await jobs()])).not.toContain(payload.userId);
});
