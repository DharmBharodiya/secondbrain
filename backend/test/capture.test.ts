import { afterEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
import { sweepEnrichment, ensureEnrichmentSweep } from "../src/jobs/enrichmentSweep.js";
import { displayTitle } from "../src/shared/urls.js";
import { UploadFile } from "../src/utils/UploadFile.js";
afterEach(() => vi.restoreAllMocks());
it.each([["https://youtu.be/abc", "youtube"], ["https://x.com/owner/status/123", "twitter"], ["https://example.com/story", "article"], ["https://constructor/story", "article"], ["https://__proto__/story", "article"]])("captures a titleless %s link with detected type %s", async (link, type) => {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send({ link }).expect(201);
  expect(await models.ContentModel.findOne()).toMatchObject({ title: "", type, link, enrichment: { status: "pending" } });
});
it("retains manual type/title overrides", async () => {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send({ link: "https://youtube.com/watch?v=abc", type: "quote", title: "My title" }).expect(201);
  expect(await models.ContentModel.findOne()).toMatchObject({ title: "My title", type: "quote" });
});
it("captures a titleless image file and detects its kind", async () => {
  const { token } = await createUser();
  vi.mocked(UploadFile).mockResolvedValueOnce({ secure_url: "https://images.example/image.png", public_id: "image", resource_type: "image" });
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  await api.post("/api/v1/content").set("Authorization", token).attach("file", png, { filename: "image.png", contentType: "image/png" }).expect(201);
  expect(await models.ContentModel.findOne()).toMatchObject({ title: "", type: "image" });
});
it("captures a note using its first line (80 chars) and keeps all text", async () => {
  const { token } = await createUser(); const text = "A".repeat(100) + "\nSecond line";
  await api.post("/api/v1/content").set("Authorization", token).send({ text }).expect(201);
  expect(await models.ContentModel.findOne()).toMatchObject({ title: "A".repeat(80), type: "note", notes: text });
});
it("rejects an empty capture and still validates supplied titles", async () => {
  const { token } = await createUser();
  for (const body of [{}, { text: "   " }, { link: "https://example.com", title: "x".repeat(201) }]) await api.post("/api/v1/content").set("Authorization", token).send(body).expect(400);
});
it.each(["https://example.com/story great read", "https://example.com/story\nMy thoughts"])("rejects %j as a link", async link => {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send({ link }).expect(400);
  expect(await models.ContentModel.countDocuments()).toBe(0);
});
it("refreshes only an owner's linked content and limits refreshes to 20 per hour", async () => {
  const { user, token } = await createUser(); const foreign = await createUser("other");
  const item = await models.ContentModel.create({ userId: user._id, link: "https://example.com", enrichment: { status: "done" } });
  const path = `/api/v1/content/${item._id}/enrich`;
  await api.post(path).expect(401); await api.post(path).set("Authorization", foreign.token).expect(404);
  for (let index = 0; index < 20; index++) await api.post(path).set("Authorization", token).expect(202);
  await api.post(path).set("Authorization", token).expect(429);
  expect(await models.JobModel.countDocuments({ type: "enrich-content" })).toBe(1);
  expect((await models.ContentModel.findById(item._id))?.enrichment?.status).toBe("pending");
});
it("recovers at most 100 stale pending records, dedupes active jobs and schedules its next run", async () => {
  const now = new Date("2026-01-01T01:00:00Z"), old = new Date(now.getTime() - 6 * 60000);
  await models.ContentModel.insertMany(Array.from({ length: 102 }, () => ({ link: "https://example.com", enrichment: { status: "pending", requestedAt: old }, updatedAt: old })));
  await models.ContentModel.create({ link: "https://example.com/recent", enrichment: { status: "pending", requestedAt: now } });
  await sweepEnrichment({}, now);
  expect(await models.JobModel.countDocuments({ type: "enrich-content" })).toBe(100);
  const next = await models.JobModel.findOne({ type: "sweep-enrichment" });
  expect(next?.runAt).toEqual(new Date(now.getTime() + 10 * 60000));
  await sweepEnrichment({}, now);
  expect(await models.JobModel.countDocuments({ type: "enrich-content" })).toBe(102);
  await ensureEnrichmentSweep(now);
  expect(await models.JobModel.countDocuments({ type: "sweep-enrichment" })).toBe(1);
});
it("recovers legacy pending records without requestedAt and ignores completed records", async () => {
  const now = new Date("2026-01-01T01:00:00Z"), old = new Date(now.getTime() - 6 * 60000);
  const result = await models.ContentModel.collection.insertOne({ link: "https://example.com/legacy", enrichment: { status: "pending" }, updatedAt: old });
  await models.ContentModel.create({ link: "https://example.com/done", enrichment: { status: "done", requestedAt: old } });
  await sweepEnrichment({}, now);
  expect(await models.JobModel.countDocuments({ type: "enrich-content" })).toBe(1);
  expect((await models.JobModel.findOne({ type: "enrich-content" }))?.payload).toEqual({ contentId: result.insertedId.toString() });
});
it.each([
  [{ title: "User", meta: { title: "Fetched" }, link: "https://example.com/a" }, "User"],
  [{ title: "", meta: { title: "Fetched" }, link: "https://example.com/a" }, "Fetched"],
  [{ link: "https://example.com/a" }, "example.com"], [{ link: "invalid" }, "Untitled"],
])("uses display-title precedence", (item, expected) => expect(displayTitle(item)).toBe(expected));
