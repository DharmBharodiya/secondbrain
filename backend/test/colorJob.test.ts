import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import sharp from "sharp";
import { api, createUser, models } from "./helpers.js";
import { enrichContent } from "../src/enrichment/handler.js";
import { safeFetch, safeFetchImage } from "../src/integrations/fetcher.js";
import { Worker } from "../src/jobs/queue.js";
import { extractColors, scheduleColors } from "../src/modules/colors/job.js";
import { UploadFile } from "../src/utils/UploadFile.js";
vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("undici", () => ({ Agent: class { async destroy() {} } }));
vi.mock("../src/modules/search/embeddings.js", () => ({ scheduleEmbedding: vi.fn(), deleteEmbedding: vi.fn() }));

const localFetch = globalThis.fetch, fetchMock = vi.fn<typeof fetch>();
const png = (color: string) => sharp({ create: { width: 40, height: 40, channels: 3, background: color } }).png().toBuffer();
const image = (bytes: Uint8Array, type = "image/png") => new Response(new Uint8Array(bytes), { headers: { "content-type": type } });
const page = (thumbnail: string) => new Response(`<title>Page</title><meta property="og:image" content="${thumbnail}">`, { headers: { "content-type": "text/html" } });
// Cooldowns live for the process, so every test uses its own hostname.
let count = 0, thumbnailUrl = "", orange: Buffer;
beforeEach(async () => {
  thumbnailUrl = `https://images-${++count}.example/a.png`; orange = await png("#ff7a00");
  vi.stubGlobal("fetch", ((input, options) => String(input).startsWith("http://127.0.0.1") ? localFetch(input, options) : fetchMock(input, options)) as typeof fetch);
  fetchMock.mockReset().mockImplementation(async () => image(orange));
  vi.mocked(lookup).mockReset().mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
});
afterEach(() => { vi.unstubAllGlobals(); });
async function item(fields: object = {}) {
  const { user, token } = await createUser(`user-${Math.random()}`);
  const { _id } = await models.ContentModel.create({ userId: user._id, title: "Item", meta: { thumbnailUrl }, paletteStatus: "pending", ...fields });
  return { id: _id.toString(), token };
}
const read = async (id: string) => (await models.ContentModel.findById(id).lean())!;
const jobs = (status?: string) => models.JobModel.find({ type: "extract-colors", ...(status ? { status: status as "queued" } : {}) }).lean();
const worker = (now?: () => Date) => new Worker({ "extract-colors": extractColors, "enrich-content": enrichContent }, { random: () => 0, ...(now ? { now } : {}) });

it("stores the palette, buckets and source of a thumbnail without marking the item as edited", async () => {
  const { id } = await item(), before = await read(id);
  await extractColors({ contentId: id });
  const after = await read(id);
  expect(after).toMatchObject({ paletteStatus: "done", paletteSource: "thumbnail", colorBuckets: ["orange"], palette: [{ hex: "#ff7a00", weight: 1 }] });
  expect(after.palette[0]!.lab).toHaveLength(3); expect(after.updatedAt).toEqual(before.updatedAt);
  expect(fetchMock).toHaveBeenCalledOnce();
});
it("prefers the owner's upload, and asks Cloudinary for the small copy the lists use", async () => {
  const { id } = await item({ imageUrl: "https://res.cloudinary.com/test-cloud/image/upload/v1/archive/photo.png" });
  await extractColors({ contentId: id });
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["https://res.cloudinary.com/test-cloud/image/upload/f_auto,q_auto,w_600/v1/archive/photo.png"]);
  expect((await read(id)).paletteSource).toBe("upload");
});
it("does nothing for deleted items, and fetches nothing for items without an image", async () => {
  const { id } = await item({ meta: {}, link: "https://example.com/page" });
  await extractColors({ contentId: id }); expect((await read(id)).paletteStatus).toBe("none");
  await models.ContentModel.deleteOne({ _id: id }); await extractColors({ contentId: id });
  expect(fetchMock).not.toHaveBeenCalled(); await expect(extractColors({ contentId: "nope" })).rejects.toThrow();
});
it("runs after an image upload", async () => {
  const { token } = await createUser();
  vi.mocked(UploadFile).mockResolvedValueOnce({ secure_url: "https://res.cloudinary.com/test-cloud/image/upload/v1/up.png", public_id: "up", resource_type: "image" } as never);
  const { body } = await api.post("/api/v1/content").set("Authorization", token).field("type", "image").attach("file", orange, { filename: "a.png", contentType: "image/png" }).expect(201);
  expect((await read(body.contentId)).paletteStatus).toBe("pending"); expect(fetchMock).not.toHaveBeenCalled();
  expect(await worker().runOnce()).toBe(true);
  expect(await read(body.contentId)).toMatchObject({ paletteStatus: "done", paletteSource: "upload", colorBuckets: ["orange"] });
});
it("runs after enrichment finds a thumbnail, again only when it changes, and clears colors with the thumbnail", async () => {
  const link = `https://pages-${count}.example/story`, { id, token } = await item({ link, meta: {}, paletteStatus: "none" });
  fetchMock.mockImplementation(async input => String(input) === link ? page(thumbnailUrl) : image(orange));
  await enrichContent({ contentId: id }); expect(await read(id)).toMatchObject({ paletteStatus: "pending" }); expect(await jobs("queued")).toHaveLength(1);
  await worker().runOnce(); expect((await read(id)).colorBuckets).toEqual(["orange"]);
  await enrichContent({ contentId: id }); expect(await jobs("queued")).toHaveLength(0); expect((await read(id)).paletteStatus).toBe("done");
  const blue = await png("#2563eb");
  fetchMock.mockImplementation(async input => String(input) === link ? page(thumbnailUrl + "?v=2") : image(blue));
  await enrichContent({ contentId: id }); expect(await read(id)).toMatchObject({ paletteStatus: "pending", palette: [], colorBuckets: [] });
  await worker().runOnce(); expect((await read(id)).colorBuckets).toEqual(["blue"]);
  await api.put(`/api/v1/content/${id}`).set("Authorization", token).send({ link: "https://elsewhere.example/" }).expect(200);
  expect(await read(id)).toMatchObject({ paletteStatus: "none", palette: [], colorBuckets: [], paletteSource: null });
});
it("does not store the colors of a thumbnail that was replaced during the request, and the new one gets its own job", async () => {
  const { id } = await item(); await scheduleColors(id);
  fetchMock.mockImplementationOnce(async () => {
    await models.ContentModel.updateOne({ _id: id }, { $set: { "meta.thumbnailUrl": thumbnailUrl + "?new" } }); await scheduleColors(id);
    return image(await png("#2563eb"));
  });
  await worker().runOnce(); expect(await read(id)).toMatchObject({ paletteStatus: "pending", palette: [] });
  await worker().runOnce(); expect(await read(id)).toMatchObject({ paletteStatus: "done", colorBuckets: ["orange"] });
});
it("retries a failed request with backoff and recovers", async () => {
  const { id } = await item(); await scheduleColors(id); let now = new Date();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
  await worker(() => now).runOnce();
  const [job] = await jobs(); expect(job).toMatchObject({ status: "queued", attempts: 1 }); expect((await read(id)).paletteStatus).toBe("failed");
  now = job!.runAt; await worker(() => now).runOnce(); expect((await read(id)).paletteStatus).toBe("done");
});
it("waits for a busy host without using up an attempt", async () => {
  const { id } = await item(); await scheduleColors(id); let release!: () => void;
  fetchMock.mockImplementationOnce(() => new Promise(done => { release = () => done(image(orange)); }));
  const other = safeFetchImage(thumbnailUrl); await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  await worker().runOnce();
  expect((await jobs())[0]).toMatchObject({ status: "queued", attempts: 0 }); expect((await read(id)).paletteStatus).toBe("pending"); expect(fetchMock).toHaveBeenCalledOnce();
  release(); await other;
});
it("follows Retry-After when it is rate limited", async () => {
  const { id } = await item(); await scheduleColors(id); const start = Date.now();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 429, headers: { "retry-after": "120" } }));
  await worker().runOnce();
  const [job] = await jobs(); expect(job).toMatchObject({ status: "queued", attempts: 1 }); expect(job!.runAt.getTime()).toBeGreaterThanOrEqual(start + 120000);
});
it.each<[string, () => void]>([
  ["not an image", () => { fetchMock.mockResolvedValue(new Response("<html>", { headers: { "content-type": "text/html" } })); }],
  ["an SVG", () => { fetchMock.mockResolvedValue(image(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), "image/svg+xml")); }],
  ["mislabelled", () => { fetchMock.mockResolvedValue(image(Buffer.from("MZ not an image"))); }],
  ["on a private address", () => { vi.mocked(lookup).mockResolvedValue([{ address: "10.0.0.1", family: 4 }] as never); }],
])("gives up at once when the image is %s", async (_name, prepare) => {
  const { id } = await item(); prepare(); await scheduleColors(id); await worker().runOnce();
  expect((await jobs())[0]).toMatchObject({ status: "done", attempts: 0 }); expect(await read(id)).toMatchObject({ paletteStatus: "failed", palette: [] });
});

it.each(["http://127.0.0.1/a.png", "http://169.254.169.254/a.png", "http://localhost/a.png", "https://user:pass@example.com/a.png", "https://example.com:8443/a.png", "file:///a.png"])("never fetches an image from %s", async url => {
  await expect(safeFetchImage(url)).rejects.toMatchObject({ code: "blocked_url" }); expect(fetchMock).not.toHaveBeenCalled();
});
it("checks every redirect of an image", async () => {
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest" } }));
  await expect(safeFetchImage(thumbnailUrl)).rejects.toMatchObject({ code: "blocked_url" }); expect(fetchMock).toHaveBeenCalledOnce();
});
it("allows images up to 5 MB, for this job only", async () => {
  const limit = 5 * 1024 * 1024;
  fetchMock.mockResolvedValueOnce(image(new Uint8Array(limit))); expect((await safeFetchImage(thumbnailUrl)).body.length).toBe(limit);
  fetchMock.mockResolvedValueOnce(image(new Uint8Array(limit + 1))); await expect(safeFetchImage(thumbnailUrl)).rejects.toMatchObject({ code: "too_large" });
  fetchMock.mockResolvedValueOnce(new Response("x", { headers: { "content-type": "image/png", "content-length": String(limit + 1) } })); await expect(safeFetchImage(thumbnailUrl)).rejects.toMatchObject({ code: "too_large" });
  await expect(safeFetch(thumbnailUrl)).rejects.toMatchObject({ code: "content_type" });
});
