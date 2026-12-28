import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
import { sweepEnrichment } from "../src/jobs/enrichmentSweep.js";
import { deleteAccount } from "../src/modules/account/deletion.js";
import { deleteOrphanTags, sweepOrphanTags } from "../src/utils/tags.js";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const later = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
const titles = async () => (await models.TagModel.find().sort({ title: 1 }).lean()).map(tag => tag.title);
const save = (token: string, tags: string[]) => api.post("/api/v1/content").set("Authorization", token).send({ title: "Note", tags }).expect(201);

it("deletes the account's unused tags at once, and keeps those another user still uses", async () => {
  const owner = await createUser("owner"); const other = await createUser("other");
  await save(owner.token, ["private", "shared"]); await save(owner.token, ["private", "second"]); await save(other.token, ["shared", "theirs"]);
  await models.UserModel.updateOne({ _id: owner.user._id }, { deletedAt: new Date() });
  later(61);
  await deleteAccount({ userId: String(owner.user._id) });
  expect(await titles()).toEqual(["shared", "theirs"]);
  const listed = await api.get("/api/v1/content").set("Authorization", other.token).expect(200);
  expect(listed.body.contents[0].tags.map((tag: { title: string }) => tag.title)).toEqual(["shared", "theirs"]);
});
it("keeps a tag shared by items in different batches until the last one is gone", async () => {
  const { user } = await createUser(); const tag = await models.TagModel.create({ title: "everywhere" });
  await models.ContentModel.insertMany(Array.from({ length: 150 }, () => ({ userId: user._id, title: "Item", tags: [tag._id] })));
  await models.UserModel.updateOne({ _id: user._id }, { deletedAt: new Date() });
  await deleteAccount({ userId: String(user._id) });
  expect(await titles()).toEqual([]);
});
it("sweeps tags left behind by edited and deleted items", async () => {
  const { token } = await createUser();
  await save(token, ["dropped", "kept"]);
  const { _id } = (await models.ContentModel.findOne().lean())!;
  await api.put(`/api/v1/content/${_id}`).set("Authorization", token).send({ tags: ["kept"] }).expect(200);
  later(61); await sweepEnrichment({}); expect(await titles()).toEqual(["kept"]);
  await api.delete(`/api/v1/content/${_id}`).set("Authorization", token).expect(200);
  await sweepEnrichment({}); expect(await titles()).toEqual([]);
});
it("never deletes a tag that a request has just picked up, before or during the check", async () => {
  const { user, token } = await createUser();
  const tag = await models.TagModel.create({ title: "reused", usedAt: new Date(Date.now() - 3600000) });
  const distinct = models.ContentModel.distinct.bind(models.ContentModel);
  // The request arrives after the check for references and before the delete.
  vi.spyOn(models.ContentModel, "distinct").mockImplementationOnce((async (...args: Parameters<typeof distinct>) => {
    const result = await distinct(...args); await save(token, ["reused"]); return result;
  }) as never);
  await deleteOrphanTags([tag._id]);
  expect((await models.ContentModel.findOne({ userId: user._id }).lean())!.tags).toEqual([tag._id]);
  expect(await titles()).toEqual(["reused"]);
  // Marked by a request that has not saved its item yet.
  await models.ContentModel.deleteMany({});
  await sweepOrphanTags(); expect(await titles()).toEqual(["reused"]);
  later(61); await sweepOrphanTags(); expect(await titles()).toEqual([]);
});
it("checks a bounded batch each time and gets through every tag", async () => {
  const { user } = await createUser();
  const tags = await models.TagModel.create(Array.from({ length: 6 }, (_, i) => ({ title: `t${i}` })));
  await models.ContentModel.create({ userId: user._id, title: "Item", tags: tags.slice(0, 4).map(tag => tag._id) });
  // The first two batches hold only tags in use, and must not hide the unused ones.
  for (const left of [6, 6, 4]) { later(1); await sweepOrphanTags(2); expect(await models.TagModel.countDocuments()).toBe(left); }
  expect(await titles()).toEqual(["t0", "t1", "t2", "t3"]);
});
