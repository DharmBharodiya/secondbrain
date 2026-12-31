import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api, createUser, models } from "./helpers.js";
import { safeFetch } from "../src/integrations/fetcher.js";
import { enrichContent, reconcileEnrichment } from "../src/enrichment/handler.js";
import { Worker } from "../src/jobs/queue.js";
vi.mock("../src/integrations/fetcher.js", async original => ({ ...await original<object>(), safeFetch: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: vi.fn(async () => { throw new Error("Real DNS forbidden in tests"); }) }));
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Real fetch forbidden in tests"); }));
  vi.mocked(safeFetch).mockReset().mockRejectedValue(new Error("Unexpected network call"));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
async function save(link: string) {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send({ title: "My title", notes: "My notes", type: "article", link }).expect(201);
  return { content: (await models.ContentModel.findOne())!, token };
}
it("enqueues creation and only changed links, never fetching in the HTTP request", async () => {
  const { content, token } = await save("https://example.com/story?utm_source=share");
  expect(content.canonicalUrl).toBe("https://example.com/story");
  expect(content.enrichment?.status).toBe("pending"); expect(await models.JobModel.countDocuments()).toBe(1);
  expect(safeFetch).not.toHaveBeenCalled();
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ title: "Changed title" }).expect(200);
  expect(await models.JobModel.countDocuments({ type: "enrich-content" })).toBe(1);
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ link: "https://example.com/other" }).expect(200);
  expect(await models.JobModel.countDocuments({ type: "enrich-content" })).toBe(1); // Active dedupe, handler reads latest content.
});
it.each([
  ["https://youtu.be/dQw4w9WgXc", "https://www.youtube.com/oembed"],
  ["https://open.spotify.com/track/abc", "https://open.spotify.com/oembed"],
  ["https://twitter.com/owner/status/123", "https://publish.x.com/oembed"],
])("fills metadata from official oEmbed for %s without overwriting user fields", async (link, endpoint) => {
  const { content } = await save(link);
  vi.mocked(safeFetch).mockResolvedValue({ url: endpoint, contentType: "application/json", text: JSON.stringify({ title: "Provider title", author_name: "Author", provider_name: "Provider", thumbnail_url: "https://images.example/thumb.jpg" }) });
  await enrichContent({ contentId: content._id.toString() });
  expect(safeFetch).toHaveBeenCalledWith(expect.stringContaining(endpoint + "?"));
  expect(await models.ContentModel.findById(content._id)).toMatchObject({ title: "My title", notes: "My notes", meta: { title: "Provider title", author: "Author", siteName: "Provider", thumbnailUrl: "https://images.example/thumb.jpg" }, enrichment: { status: "done" } });
});
it("extracts Open Graph/Twitter/title/description fallbacks without executing markup", async () => {
  const { content } = await save("https://example.com/story");
  vi.mocked(safeFetch).mockResolvedValue({ url: "https://example.com/story", contentType: "text/html", text: `<title>Fallback &amp; title</title><meta property="og:title" content="OG &amp; title"><meta name="description" content="Description"><meta name="twitter:image" content="/thumb.jpg"><meta property="og:site_name" content="Example"><meta name="author" content="Author"><meta property="article:published_time" content="2026-01-01T00:00:00Z"><script>throw new Error('must not run')</script>` });
  await enrichContent({ contentId: content._id.toString() });
  expect(await models.ContentModel.findById(content._id)).toMatchObject({ title: "My title", notes: "My notes", meta: { title: "OG & title", description: "Description", thumbnailUrl: "https://example.com/thumb.jpg", siteName: "Example", author: "Author", publishedAt: new Date("2026-01-01") } });
});
it("uses HTML when oEmbed is unavailable and skips Instagram without network access", async () => {
  const { content, token } = await save("https://youtu.be/dQw4w9WgXc");
  vi.mocked(safeFetch).mockRejectedValueOnce(new Error("Provider unavailable")).mockResolvedValueOnce({ url: content.link!, contentType: "text/html", text: "<title>HTML fallback</title>" });
  await enrichContent({ contentId: content._id.toString() });
  expect((await models.ContentModel.findById(content._id))?.meta?.title).toBe("HTML fallback");
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ link: "https://instagram.com/p/abc/" }).expect(200);
  vi.mocked(safeFetch).mockClear(); await enrichContent({ contentId: content._id.toString() });
  expect(safeFetch).not.toHaveBeenCalled(); expect((await models.ContentModel.findById(content._id))?.enrichment?.status).toBe("skipped");
});
it("marks failures with a safe message and retries via the worker", async () => {
  const { content } = await save("https://example.com/story");
  vi.mocked(safeFetch).mockRejectedValue(new Error("mongodb://private:password@internal/secret"));
  const worker = new Worker({ "enrich-content": enrichContent }); await worker.runOnce();
  const result = await models.ContentModel.findById(content._id);
  expect(result?.enrichment?.status).toBe("failed");
  expect(result?.enrichment?.error).toBe("Could not enrich this link.");
  expect((await models.JobModel.findOne())?.attempts).toBe(1);
});
it("never applies stale metadata after a link edit and schedules the new input after dedupe releases", async () => {
  const { content, token } = await save("https://example.com/old");
  vi.mocked(safeFetch).mockImplementationOnce(async () => {
    await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ link: "https://example.com/new" }).expect(200);
    return { url: "https://example.com/old", contentType: "text/html", text: "<title>Stale</title>" };
  });
  const worker = new Worker({ "enrich-content": enrichContent }, { onSettled: reconcileEnrichment });
  await worker.runOnce();
  expect((await models.ContentModel.findById(content._id))?.meta?.title).not.toBe("Stale");
  const job = await models.JobModel.findOne();
  expect(job?.status).toBe("queued");
});
it("clearing a link clears enrichment and deleted content triggers no fetch", async () => {
  const { content, token } = await save("https://example.com/story");
  await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ link: null }).expect(200);
  expect(await models.ContentModel.findById(content._id)).toMatchObject({ canonicalUrl: "", meta: {}, enrichment: { status: "skipped" } });
  await models.ContentModel.deleteOne({ _id: content._id });
  await enrichContent({ contentId: content._id.toString() }); expect(safeFetch).not.toHaveBeenCalled();
});
it("requeues an edit made after enrichment finishes but before the active job releases its dedupe key", async () => {
  const { content, token } = await save("https://example.com/old");
  vi.mocked(safeFetch).mockResolvedValue({ url: "https://example.com/old", contentType: "text/html", text: "<title>Old</title>" });
  const worker = new Worker({ "enrich-content": async payload => {
    await enrichContent(payload);
    await api.put(`/api/v1/content/${content._id}`).set("Authorization", token).send({ link: "https://example.com/new" }).expect(200);
  } }, { onSettled: reconcileEnrichment });
  await worker.runOnce();
  expect(await models.JobModel.countDocuments({ status: "done" })).toBe(1);
  expect(await models.JobModel.countDocuments({ status: "queued", dedupeKey: `enrich:${content._id}` })).toBe(1);
  expect(await models.ContentModel.findById(content._id)).toMatchObject({ meta: {}, enrichment: { status: "pending" } });
});
it("a queue write failure preserves the saved content with an explicit failure status", async () => {
  vi.spyOn(models.JobModel, "create").mockRejectedValueOnce(new Error("Internal credentials must not escape"));
  const { content } = await save("https://example.com/story");
  expect(content.enrichment).toMatchObject({ status: "failed", error: "Metadata job could not be scheduled." });
  expect(content.title).toBe("My title");
});
it.each(["http://", "https://user:password@example.com"])("rejects an invalid link before creating content/jobs (%s)", async link => {
  const { token } = await createUser();
  await api.post("/api/v1/content").set("Authorization", token).send({ title: "Title", type: "article", link }).expect(400);
  expect(await models.ContentModel.countDocuments()).toBe(0); expect(await models.JobModel.countDocuments()).toBe(0);
});
