import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { lookup } from "node:dns/promises";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { api, createUser, models, spendRateLimit } from "./helpers.js";
import cloudinary from "../src/config/cloudinary.js";
import { safeFetch } from "../src/integrations/fetcher.js";
import { Worker } from "../src/jobs/queue.js";
import { getLogger } from "../src/logger.js";
import { imageCheckLimiter } from "../src/middlewares/rateLimits.js";
import { deleteAccount, requestAccountDeletion } from "../src/modules/account/deletion.js";
import { createToken } from "../src/modules/tokens/service.js";
import { convertImageLink } from "../src/modules/images/job.js";
import { IMAGE_MAX_BYTES } from "../src/shared/imageLinks.js";
import { UploadFile } from "../src/utils/UploadFile.js";
vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("undici", () => ({ Agent: class { async destroy() {} } }));

const localFetch = globalThis.fetch, fetchMock = vi.fn<typeof fetch>();
const picture = sharp({ create: { width: 8, height: 6, channels: 3, background: "#ff7a00" } });
const png = await picture.clone().png().toBuffer();
const files = { "image/png": png, "image/jpeg": await picture.clone().jpeg().toBuffer(), "image/webp": await picture.clone().webp().toBuffer(), "image/gif": await picture.clone().gif().toBuffer(), "image/avif": await picture.clone().avif().toBuffer() };
const hashOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const method = (options?: RequestInit) => options?.method ?? "GET";
const requests = () => fetchMock.mock.calls.map(([url, options]) => `${method(options)} ${String(url)}`);
/** Answers HEAD with the headers, and GET with the headers and the body. */
const serve = (type: string, body: Uint8Array | string = png, headers: Record<string, string> = {}) =>
  fetchMock.mockImplementation(async (_url, options) => new Response(method(options) === "HEAD" ? null : body as BodyInit, { headers: { "content-type": type, ...headers } }));
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

// Cooldowns live for the process, so every test uses its own hostname.
let count = 0, link = "", uploads = 0;
beforeEach(() => {
  link = `https://photos-${++count}.example/photo`; uploads = 0;
  vi.stubGlobal("fetch", ((input, options) => String(input).startsWith("http://127.0.0.1") ? localFetch(input, options) : fetchMock(input, options)) as typeof fetch);
  fetchMock.mockReset(); serve("image/png");
  vi.mocked(lookup).mockReset().mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never);
  vi.mocked(UploadFile).mockReset().mockImplementation(async () => { const id = `archive/copy-${++uploads}`; return { secure_url: `https://res.cloudinary.com/test-cloud/image/upload/v1/${id}.png`, public_id: id, resource_type: "image", width: 8, height: 6 } as never; });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const save = async (token: string, body: object) => (await api.post("/api/v1/content").set("Authorization", token).send(body).expect(201)).body as { message: string; contentId: string; reason?: string };
const read = async (id: string) => (await models.ContentModel.findById(id).lean())!;
const check = async (token: string, body: object) => (await api.post("/api/v1/content/check-image").set("Authorization", token).send(body).expect(200)).body;
const jobTypes = async () => (await models.JobModel.find().lean()).map(job => job.type).sort();
const destroys = () => vi.spyOn(cloudinary.uploader, "destroy").mockReset().mockResolvedValue({ result: "ok" });

it.each(Object.entries(files))("saves an address that answers with %s as an image, whatever the address looks like", async (type, bytes) => {
  serve(`${type}; charset=binary`, bytes); const { token } = await createUser();
  const { contentId, reason } = await save(token, { link: link + "?utm_source=x&id=1", notes: "Mine", tags: "a,b" });
  expect(reason).toBeUndefined();
  expect(await read(contentId)).toMatchObject({
    type: "image", link: null, title: "", notes: "Mine", tagNames: ["a", "b"], sourceUrl: link + "?utm_source=x&id=1", sourceKind: null, canonicalUrl: link + "?id=1",
    imagePublicId: "archive/copy-1", imageResourceType: "image", imageWidth: 8, imageHeight: 6, imageHash: hashOf(bytes), paletteStatus: "pending", enrichment: { status: "skipped" },
  });
  expect(vi.mocked(UploadFile).mock.calls[0]![0].equals(bytes)).toBe(true);
  expect(await jobTypes()).toEqual(["embed-content", "extract-colors"]);
  expect(requests()).toEqual([`HEAD ${link}?utm_source=x&id=1`, `GET ${link}?utm_source=x&id=1`]);
});
it("unwraps a Google Images link before anything is requested", async () => {
  const { token } = await createUser();
  const { contentId } = await save(token, { link: `https://www.google.com/imgres?${new URLSearchParams({ imgurl: link, imgrefurl: "https://example.com/page" })}` });
  expect(await read(contentId)).toMatchObject({ type: "image", sourceUrl: link });
  expect(requests()).toEqual([`HEAD ${link}`, `GET ${link}`]);
});
it("asks for the start of the file when HEAD is refused, and reads no more than that", async () => {
  const pulled = vi.fn(), { token } = await createUser();
  fetchMock.mockImplementation(async (_url, options) => {
    if (method(options) === "HEAD") return new Response(null, { status: 405 });
    // This server ignores the range and would send everything.
    return new Headers(options?.headers).has("range") ? new Response(new ReadableStream({ pull(controller) { pulled(); controller.enqueue(new Uint8Array(4096)); } }), { headers: { "content-type": "image/png" } })
      : new Response(new Uint8Array(png), { headers: { "content-type": "image/png" } });
  });
  expect((await read((await save(token, { link })).contentId)).type).toBe("image");
  expect(fetchMock.mock.calls.map(([, options]) => [method(options), new Headers(options?.headers).get("range")])).toEqual([["HEAD", null], ["GET", "bytes=0-4095"], ["GET", null]]);
  expect(pulled.mock.calls.length).toBeLessThan(4);
});
it("reads the full size from a partial answer", async () => {
  const { token } = await createUser();
  fetchMock.mockImplementation(async (_url, options) => method(options) === "HEAD" ? new Response(null, { status: 403 })
    : new Response("x", { status: 206, headers: { "content-type": "image/png", "content-range": `bytes 0-0/${IMAGE_MAX_BYTES + 1}` } }));
  expect((await save(token, { link })).reason).toContain("larger than 10 MB"); expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("keeps saving ordinary pages as links, after one HEAD request and without a remark", async () => {
  serve("text/html", "<title>Story</title>"); const { token } = await createUser();
  const { contentId, message, reason } = await save(token, { link });
  expect({ message, reason }).toEqual({ message: "Content added.", reason: undefined });
  expect(await read(contentId)).toMatchObject({ type: "article", link, sourceUrl: null, enrichment: { status: "pending" } });
  expect(requests()).toEqual([`HEAD ${link}`]); expect(await jobTypes()).toEqual(["enrich-content"]); expect(UploadFile).not.toHaveBeenCalled();
});
it("requests nothing for known sites, notes and links with another chosen type", async () => {
  const { token } = await createUser();
  for (const body of [{ link: "https://youtu.be/dQw4w9WgXcQ" }, { link, type: "article" }, { link, type: "quote" }, { text: "A note" }]) await save(token, body);
  expect(fetchMock).not.toHaveBeenCalled();
});
it.each<[string, string, Uint8Array | string, Record<string, string>, string]>([
  ["is an SVG", "image/svg+xml", "<svg xmlns='http://www.w3.org/2000/svg'/>", {}, "SVG images can't be copied"],
  ["has an unsupported type", "image/bmp", "BM", {}, "only JPEG, PNG, WebP, GIF and AVIF"],
  ["is a web page labelled as an image", "image/png", "<html><script>1</script></html>", {}, "the file is not a JPEG, PNG, WebP, GIF or AVIF image"],
  ["is an SVG labelled as an image", "image/png", "<svg xmlns='http://www.w3.org/2000/svg'/>", {}, "the file is not a JPEG, PNG, WebP, GIF or AVIF image"],
  ["is an SVG with an XML header labelled as an image", "image/webp", "<?xml version='1.0'?><svg xmlns='http://www.w3.org/2000/svg'/>", {}, "the file is not a JPEG, PNG, WebP, GIF or AVIF image"],
  ["is of an unsupported kind labelled as an image", "image/jpeg", Buffer.concat([Buffer.from("BM"), Buffer.alloc(100)]), {}, "the file is not a JPEG, PNG, WebP, GIF or AVIF image"],
  ["is nothing known", "image/gif", Buffer.alloc(64, 7), {}, "the file is not a JPEG, PNG, WebP, GIF or AVIF image"],
  ["says it is too large", "image/png", png, { "content-length": String(IMAGE_MAX_BYTES + 1) }, "larger than 10 MB"],
  ["turns out to be too large", "image/png", Buffer.concat([png, Buffer.alloc(IMAGE_MAX_BYTES)]), {}, "larger than 10 MB"],
])("saves a link and says why when the image %s", async (_name, type, body, headers, reason) => {
  serve(type, body, headers); const { token } = await createUser();
  const saved = await save(token, { link });
  expect(saved.reason).toContain(reason); expect(saved.message).toBe(`Saved as a link, because ${saved.reason}.`);
  expect(await read(saved.contentId)).toMatchObject({ type: "article", link, imageUrl: "", sourceUrl: null, canonicalUrl: link }); expect(UploadFile).not.toHaveBeenCalled();
});
it.each(Object.entries(files))("saves an image that is really %s when it is labelled as another supported type", async (type, bytes) => {
  serve(type === "image/jpeg" ? "image/png" : "image/jpeg", bytes); const { token } = await createUser();
  const { contentId, reason } = await save(token, { link: link + ".jpg" }); expect(reason).toBeUndefined();
  expect(await read(contentId)).toMatchObject({ type: "image", link: null, sourceUrl: link + ".jpg", imageHash: hashOf(bytes) });
  // The upload gets the unchanged file and no label, so the storage names it after its content too.
  expect(vi.mocked(UploadFile).mock.calls).toEqual([[bytes]]);
});
it("does not download a file that is said to be too large", async () => {
  serve("image/png", png, { "content-length": String(IMAGE_MAX_BYTES + 1) }); await save((await createUser()).token, { link });
  expect(requests()).toEqual([`HEAD ${link}`]);
});
it.each<[string, () => void, string]>([
  ["refuses", () => { fetchMock.mockImplementation(async () => new Response(null, { status: 403 })); }, "did not let Archive copy"],
  ["is rate limited", () => { fetchMock.mockImplementation(async () => new Response(null, { status: 429 })); }, "wait before trying again"],
  ["cannot be reached", () => { fetchMock.mockRejectedValue(new Error("reset")); }, "could not be reached"],
  ["answers with a page", () => { serve("text/html", "<html>"); }, "does not lead to an image"],
])("explains a failure only if the address looks like an image: the site %s", async (_name, prepare, reason) => {
  prepare(); const { token } = await createUser();
  expect((await save(token, { link: link + ".jpg" })).reason).toContain(reason);
  link = `https://other-${count}.example/story`; const plain = await save(token, { link });
  expect(plain.reason).toBeUndefined(); expect((await read(plain.contentId)).link).toBe(link);
});
it("does not save an image without a picture when the type is chosen by hand", async () => {
  serve("text/html", "<html>"); const saved = await save((await createUser()).token, { link, type: "image" });
  expect(saved.reason).toContain("does not lead to an image"); expect((await read(saved.contentId)).type).toBe("article");
});
it("saves a link when the copy cannot be stored, without logging the provider's error", async () => {
  vi.mocked(UploadFile).mockRejectedValue(new Error("secret provider details")); const log = vi.spyOn(getLogger(), "error");
  const saved = await save((await createUser()).token, { link });
  expect(saved.reason).toContain("could not be stored"); expect(await read(saved.contentId)).toMatchObject({ type: "article", link });
  expect(JSON.stringify(log.mock.calls)).toContain("image_copy_failed"); expect(JSON.stringify(log.mock.calls)).not.toContain("secret provider");
});
it("removes the copy if the item cannot be saved", async () => {
  const destroy = destroys(), { token } = await createUser();
  vi.spyOn(models.ContentModel, "create").mockRejectedValueOnce(new Error("Synthetic persistence failure"));
  await api.post("/api/v1/content").set("Authorization", token).send({ link }).expect(500);
  expect(destroy).toHaveBeenCalledWith("archive/copy-1", { resource_type: "image", invalidate: true });
});

it.each(["http://127.0.0.1/a.png", "http://localhost/a.png", "http://169.254.169.254/a.png", "http://10.0.0.1/a.png", "http://[::1]/a.png", "https://example.com:8443/a.png"])("never requests %s", async address => {
  const { token } = await createUser();
  for (const target of [address, `https://www.google.com/imgres?imgurl=${encodeURIComponent(address)}`]) expect((await save(token, { link: target })).reason).toContain("not allowed to open");
  expect(fetchMock).not.toHaveBeenCalled(); expect(UploadFile).not.toHaveBeenCalled();
});
it("refuses a name that leads to a private address", async () => {
  vi.mocked(lookup).mockResolvedValue([{ address: "192.168.1.1", family: 4 }] as never);
  expect((await save((await createUser()).token, { link: link + ".png" })).reason).toContain("not allowed to open"); expect(fetchMock).not.toHaveBeenCalled();
});
it.each(["HEAD", "GET"])("refuses a redirect to a private address after %s", async when => {
  fetchMock.mockImplementation(async (_url, options) => method(options) === when ? redirect("http://169.254.169.254/latest") : new Response(null, { headers: { "content-type": "image/png" } }));
  expect((await save((await createUser()).token, { link: link + ".png" })).reason).toContain("not allowed to open");
  expect(requests().join()).not.toContain("169.254"); expect(UploadFile).not.toHaveBeenCalled();
});
it("waits for another request to the same site instead of giving up", async () => {
  let release!: () => void;
  fetchMock.mockImplementationOnce(() => new Promise(done => { release = () => done(new Response("<title>x</title>", { headers: { "content-type": "text/html" } })); }));
  const other = safeFetch(link + "/page"); await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  const { token } = await createUser(), saving = save(token, { link });
  await new Promise(resolve => { setTimeout(resolve, 150); }); expect(fetchMock).toHaveBeenCalledOnce();
  release(); await other; expect((await read((await saving).contentId)).type).toBe("image");
});

const data = (bytes: Buffer = png, type = "image/png") => `data:${type};base64,${bytes.toString("base64")}`;
it.each(["link", "text"])("saves image data sent as %s without requesting anything", async field => {
  const { token } = await createUser(), { contentId } = await save(token, { [field]: data() }), item = await read(contentId);
  expect(item).toMatchObject({ type: "image", title: "", link: null, notes: null, sourceUrl: null, sourceKind: "pasted-image", canonicalUrl: "", imageHash: hashOf(png), imageWidth: 8 });
  expect(fetchMock).not.toHaveBeenCalled(); expect(JSON.stringify(item)).not.toContain("base64");
});
it("saves image data that is labelled as another supported type", async () => {
  const { token } = await createUser(), { contentId } = await save(token, { link: data(png, "image/jpeg") });
  expect(await read(contentId)).toMatchObject({ type: "image", sourceKind: "pasted-image", imageHash: hashOf(png) });
});
it("refuses image data that is not an image, and keeps other text as a note", async () => {
  const { token } = await createUser();
  for (const [value, reason] of [[data(Buffer.from("<svg/>")), "is not a JPEG"], [data(Buffer.from("<svg/>"), "image/svg+xml"), "SVG"], [data(Buffer.from("<html>")), "is not a JPEG"]] as const) {
    const { body } = await api.post("/api/v1/content").set("Authorization", token).send({ link: value }).expect(400); expect(JSON.stringify(body)).toContain(reason);
  }
  expect(await models.ContentModel.countDocuments()).toBe(0);
  expect((await read((await save(token, { text: "data:text/plain,hello" })).contentId)).type).toBe("note"); expect(UploadFile).not.toHaveBeenCalled();
});
it("records that an uploaded file was pasted", async () => {
  const { token } = await createUser(), { body } = await api.post("/api/v1/content").set("Authorization", token).field("type", "image").field("sourceKind", "pasted-image").attach("file", png, { filename: "pasted-image.png", contentType: "image/png" }).expect(201);
  expect(await read(body.contentId)).toMatchObject({ sourceKind: "pasted-image", sourceUrl: null, imageHash: hashOf(png), imageHeight: 6 });
});

it("tells the form how a link would be saved, without storing anything", async () => {
  const { token } = await createUser();
  expect(await check(token, { link })).toEqual({ isImage: true, url: link, reason: null, matches: [] });
  serve("text/html"); expect(await check(token, { link })).toEqual({ isImage: false, url: null, reason: null, matches: [] });
  serve("image/svg+xml"); expect(await check(token, { link })).toEqual({ isImage: false, url: null, reason: "SVG images can't be copied", matches: [] });
  expect(UploadFile).not.toHaveBeenCalled(); expect(await models.ContentModel.countDocuments()).toBe(0);
});
it("requires a session and one address for a check, and limits checks", async () => {
  const { user, token } = await createUser(), post = (body: object) => api.post("/api/v1/content/check-image").set("Authorization", token).send(body);
  await api.post("/api/v1/content/check-image").send({ link }).expect(401);
  for (const body of [{}, { link: "a note" }, { link: "file:///etc/passwd" }, { link: "https://user:pass@example.com/a.png" }]) await post(body).expect(400);
  await spendRateLimit(imageCheckLimiter, String(user._id), 56); await post({ link }).expect(429); expect(fetchMock).not.toHaveBeenCalled();
});
it("reports the same address and the same content as duplicates, only to their owner", async () => {
  const { token } = await createUser(), other = await createUser("other"), { contentId } = await save(token, { link: link + "?id=1" });
  const find = async (who: string, query: object) => (await api.get("/api/v1/content/lookup").query(query).set("Authorization", who).expect(200)).body.matches.map((item: { _id: string }) => item._id);
  const wrapped = `https://www.google.com/imgres?imgurl=${encodeURIComponent(link + "?id=1&utm_source=x")}`, elsewhere = `https://mirror-${count}.example/copy`;
  for (const query of [{ url: link + "?utm_medium=y&id=1" }, { url: wrapped }, { hash: hashOf(png) }]) { expect(await find(token, query)).toEqual([contentId]); expect(await find(other.token, query)).toEqual([]); }
  expect((await check(token, { link: elsewhere })).matches).toMatchObject([{ _id: contentId }]); expect((await check(other.token, { link: elsewhere })).matches).toEqual([]);
  await api.get("/api/v1/content/lookup").query({ hash: "nope" }).set("Authorization", token).expect(400);
  await save(token, { link }); expect(await models.ContentModel.countDocuments()).toBe(2); // As for links, saving again is allowed.
});

it("deletes the copy with the item, and never for someone else", async () => {
  const destroy = destroys(), { token } = await createUser(), other = await createUser("other"), { contentId } = await save(token, { link });
  await api.get(`/api/v1/content/${contentId}`).set("Authorization", other.token).expect(404);
  await api.delete(`/api/v1/content/${contentId}`).set("Authorization", other.token).expect(404); expect(destroy).not.toHaveBeenCalled();
  await api.delete(`/api/v1/content/${contentId}`).set("Authorization", token).expect(200); expect(destroy).toHaveBeenCalledWith("archive/copy-1", { resource_type: "image", invalidate: true });
});
it("deletes the copies with the account", async () => {
  const destroy = destroys(), { user, token } = await createUser(); await save(token, { link }); await save(token, { link: data() });
  await requestAccountDeletion(user._id); await new Worker({ "delete-account": deleteAccount }, { now: () => new Date(Date.now() + 120000) }).runOnce();
  expect(destroy.mock.calls.map(([id]) => id).sort()).toEqual(["archive/copy-1", "archive/copy-2"]); expect(await models.ContentModel.countDocuments()).toBe(0);
});
it("exports where images came from, and keeps it off the public board", async () => {
  const { user, token } = await createUser(); await save(token, { link, sharing: "public" }); await save(token, { link: data() });
  const { body } = await api.get("/api/v1/export").set("Authorization", token).expect(200);
  expect(body.contents).toMatchObject([{ sourceUrl: null, sourceKind: "pasted-image" }, { sourceUrl: link, sourceKind: null, imageWidth: 8, imageHeight: 6 }]); expect(JSON.stringify(body)).not.toContain("imageHash");
  await models.LinkModel.create({ userId: user._id, hash: "board", share: true });
  const board = await api.get("/api/v1/brain/board").expect(200); expect(board.body.content).toHaveLength(1); expect(JSON.stringify(board.body)).not.toContain(link);
});
it("finds a copied image by words in its address, and recognizes it again after a link was added and removed", async () => {
  const { token } = await createUser(), { contentId } = await save(token, { link });
  expect((await api.get("/api/v1/content/search").query({ q: `photos-${count}` }).set("Authorization", token).expect(200)).body.searchResults).toMatchObject([{ _id: contentId, matchReasons: ["link"] }]);
  for (const value of ["https://example.com/page", null]) await api.put(`/api/v1/content/${contentId}`).set("Authorization", token).send({ link: value }).expect(200);
  expect((await read(contentId)).canonicalUrl).toBe(link);
});
it("follows the same rules for links that apps save", async () => {
  const { user } = await createUser(), { token } = (await createToken(user._id, 0, { name: "App", scopes: ["read", "write"], expiresAt: null }))!;
  const call = async (url: string) => {
    const { text } = await api.post("/api/v1/mcp").set({ Accept: "application/json, text/event-stream", Authorization: `Bearer ${token}` }).send({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "save_link", arguments: { url } } }).expect(200);
    return JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text).result;
  };
  expect((await call(link)).structuredContent).toMatchObject({ status: "saved", item: { type: "image", url: link } });
  for (const url of [link, `https://mirror-${count}.example/copy`]) expect((await call(url)).structuredContent).toMatchObject({ status: "duplicate", item: { url: link } });
  serve("image/svg+xml"); expect((await call(`https://vector-${count}.example/a`)).content[0].text).toContain("Saved as a private link, because SVG images can't be copied.");
  expect(await models.ContentModel.countDocuments()).toBe(2); expect(uploads).toBe(1);
});

async function saved(fields: object = {}) {
  const { user } = await createUser(`user-${Math.random()}`);
  return String((await models.ContentModel.create({ userId: user._id, link, canonicalUrl: link, provider: "article", type: "article", title: "Mine", notes: "Note", meta: { title: "Google Images" }, enrichment: { status: "failed" }, ...fields }))._id);
}
const convert = (contentId: string) => convertImageLink({ contentId });
it("converts a saved link once its content is confirmed, keeping what the owner wrote", async () => {
  const id = await saved(), before = await read(id); await convert(id); const after = await read(id);
  expect(after).toMatchObject({ type: "image", link: null, sourceUrl: link, canonicalUrl: link, title: "Mine", notes: "Note", meta: {}, enrichment: { status: "skipped" }, imagePublicId: "archive/copy-1", imageWidth: 8, imageHash: hashOf(png), paletteStatus: "pending" });
  expect(after.updatedAt).toEqual(before.updatedAt); expect(after.createdAt).toEqual(before.createdAt); expect(await jobTypes()).toEqual(["embed-content", "extract-colors"]);
  await convert(id); expect(uploads).toBe(1);
});
it("leaves a saved link alone if it is not an image, and tries again only when that can help", async () => {
  const id = await saved({ link: link + ".jpg" }), before = await read(id);
  serve("text/html"); await convert(id); serve("image/png", "<html>"); await convert(id); serve("image/svg+xml"); await convert(id);
  fetchMock.mockImplementation(async () => new Response(null, { status: 500 })); await expect(convert(id)).rejects.toThrow("Image check failed.");
  fetchMock.mockImplementation(async () => new Response(null, { status: 429 })); await expect(convert(id)).rejects.toMatchObject({ countAttempt: true });
  expect(await read(id)).toEqual(before); expect(UploadFile).not.toHaveBeenCalled(); await expect(convert("nope")).rejects.toThrow();
});
it.each<[string, (id: string) => Promise<unknown>]>([
  ["edited", id => models.ContentModel.updateOne({ _id: id }, { link: "https://example.com/other" })], ["deleted", id => models.ContentModel.deleteOne({ _id: id })],
])("throws the copy away if the item was %s in the meantime", async (_name, change) => {
  const id = await saved(), destroy = destroys(), upload = vi.mocked(UploadFile).getMockImplementation()!;
  vi.mocked(UploadFile).mockImplementationOnce(async bytes => { await change(id); return upload(bytes); });
  await convert(id); expect(destroy).toHaveBeenCalledWith("archive/copy-1", expect.anything()); expect((await models.ContentModel.findById(id))?.imageUrl).toBeFalsy();
});
it("copies nothing for an account that is being deleted", async () => {
  const id = await saved(); await models.UserModel.updateMany({}, { deletedAt: new Date() }); await convert(id); expect(fetchMock).not.toHaveBeenCalled();
});
