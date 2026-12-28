import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { api, createUser, models, spendRateLimit } from "./helpers.js";
import { openedLimiter } from "../src/middlewares/rateLimits.js";
import { loadEnv } from "../src/config/env.js";
const minute = 60000, day = 24 * 60 * minute;
type Session = Awaited<ReturnType<typeof createUser>>;
let owner: Session;
// Only Date moves; database and network timers stay real.
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"] }); owner = await createUser(); });
afterEach(() => { vi.useRealTimers(); });
const call = (method: "get" | "post" | "put", path: string, token = owner.token) => api[method]("/api/v1" + path).set("Authorization", token);
const titles = (items: { title: string }[]) => items.map(item => item.title);
const inbox = async (token = owner.token) => titles((await call("get", "/content?view=inbox", token).expect(200)).body.contents);
const count = async (token = owner.token) => (await call("get", "/content/inbox/count", token).expect(200)).body.count;
const add = (fields: Record<string, unknown> = {}) => models.ContentModel.create({ title: "Item", userId: owner.user._id, sharing: "private", ...fields });
const stored = async (id: unknown) => (await models.ContentModel.findById(id).lean())!;

describe("capture and triage", () => {
  it("puts a plain save in the Inbox and saves with an intent or why straight to the Library", async () => {
    for (const body of [{ text: "plain" }, { text: "with intent", intent: "learn" }, { text: "with why", why: "  for work  " }, { text: "blank", intent: "", why: "   " }]) {
      await call("post", "/content").send(body).expect(201);
    }
    expect((await inbox()).sort()).toEqual(["blank", "plain"]); expect(await count()).toBe(2);
    const { body } = await call("get", "/content").expect(200);
    const item = (title: string) => body.contents.find((content: { title: string }) => content.title === title);
    expect(item("plain")).toMatchObject({ intent: null, why: null, lastOpenedAt: null, openCount: 0, inInbox: true });
    expect(item("with intent")).toMatchObject({ intent: "learn", why: null, inInbox: false });
    expect(item("with why")).toMatchObject({ intent: null, why: "for work", inInbox: false });
    expect(item("plain")).not.toHaveProperty("triagedAt"); expect(item("plain")).not.toHaveProperty("openCountedAt");
  });
  it("accepts intent from the multipart capture form", async () => {
    await call("post", "/content").field("text", "form").field("intent", "try").field("why", "weekend").expect(201);
    expect(await models.ContentModel.findOne()).toMatchObject({ intent: "try", why: "weekend" });
  });
  it.each([
    ["setting intent", "put", "", { intent: "try" }], ["setting why", "put", "", { why: "for my portfolio redesign" }],
    ["opening", "post", "/opened", {}], ["marking as seen", "post", "/triage", {}],
  ] as const)("%s removes the item from the Inbox and keeps the first triage time", async (_name, method, path, body) => {
    const item = await add(); expect(await inbox()).toEqual(["Item"]);
    await call(method, `/content/${item._id}${path}`).send(body).expect(200);
    const first = (await stored(item._id)).triagedAt; expect(first).toEqual(new Date());
    expect(await inbox()).toEqual([]); expect(await count()).toBe(0);
    vi.setSystemTime(Date.now() + 60 * minute);
    await call(method, `/content/${item._id}${path}`).send(body).expect(200);
    expect((await stored(item._id)).triagedAt).toEqual(first);
  });
  it.each([{ intent: null }, { why: null }, { why: "  " }, { title: "Renamed" }])("%j is not triage", async body => {
    const item = await add(); await call("put", `/content/${item._id}`).send(body).expect(200);
    expect(await count()).toBe(1);
  });
  it("null clears intent and why without returning the item to the Inbox", async () => {
    const item = await add(); const update = (body: object) => call("put", `/content/${item._id}`).send(body);
    await update({ intent: "share", why: "team" }).expect(200);
    await update({ title: "Renamed" }).expect(200); expect(await stored(item._id)).toMatchObject({ intent: "share", why: "team" });
    await update({ intent: null, why: null }).expect(200);
    expect(await stored(item._id)).toMatchObject({ intent: null, why: null }); expect(await count()).toBe(0);
  });
  it("rejects unknown intents and a why over 140 characters", async () => {
    const item = await add();
    for (const body of [{ intent: "later" }, { why: "x".repeat(141) }, { why: 5 }]) {
      await call("post", "/content").send({ text: "x", ...body }).expect(400);
      await call("put", `/content/${item._id}`).send(body).expect(400);
    }
    await call("put", `/content/${item._id}`).send({ why: ` ${"x".repeat(140)} ` }).expect(200);
  });
});
describe("Inbox window", () => {
  it("covers exactly the last 14 days", async () => {
    const now = Date.now();
    await add({ title: "inside", createdAt: new Date(now - 14 * day) });
    await add({ title: "outside", createdAt: new Date(now - 14 * day - 1) });
    expect(await inbox()).toEqual(["inside"]); expect(await count()).toBe(1);
    const { body } = await call("get", "/content").expect(200);
    expect(body.contents.map((item: { inInbox: boolean }) => item.inInbox)).toEqual([true, false]);
  });
  it("pages newest first without gaps", async () => {
    for (let index = 0; index < 5; index++) await add({ title: `Item ${index}`, createdAt: new Date(Date.now() - Math.floor(index / 2) * minute) });
    await add({ title: "seen", triagedAt: new Date() });
    const found: string[] = []; let cursor: string | null = null;
    do {
      const { body }: { body: { contents: { title: string }[]; nextCursor: string | null } } = await call("get", `/content?view=inbox&limit=2${cursor ? `&cursor=${cursor}` : ""}`).expect(200);
      found.push(...titles(body.contents)); cursor = body.nextCursor;
    } while (cursor);
    expect(found).toEqual(["Item 1", "Item 0", "Item 3", "Item 2", "Item 4"]);
  });
  it("validates INBOX_DAYS and the view", async () => {
    expect(loadEnv(process.env).INBOX_DAYS).toBe(14); expect(loadEnv({ ...process.env, INBOX_DAYS: "7" }).INBOX_DAYS).toBe(7);
    for (const value of ["0", "366", "1.5", "soon"]) expect(() => loadEnv({ ...process.env, INBOX_DAYS: value })).toThrow(/INBOX_DAYS/);
    await call("get", "/content?view=archive").expect(400);
  });
});
describe("opened", () => {
  it("lists the owner's opened items, last opened first, up to the limit", async () => {
    const other = await createUser("other");
    const items = [];
    for (const title of ["A", "B", "C", "Never opened"]) items.push(await add({ title }));
    await models.ContentModel.create({ title: "Foreign", userId: other.user._id, lastOpenedAt: new Date() });
    await models.StarModel.create({ userId: owner.user._id, contentId: items[1]!._id });
    for (const index of [2, 0, 1]) { await call("post", `/content/${items[index]!._id}/opened`).expect(200); vi.setSystemTime(Date.now() + minute); }
    const { body } = await call("get", "/content?view=recent").expect(200);
    expect(titles(body.contents)).toEqual(["B", "A", "C"]); expect(body).toMatchObject({ nextCursor: null, starredIds: [String(items[1]!._id)] });
    expect(titles((await call("get", "/content?view=recent&limit=2").expect(200)).body.contents)).toEqual(["B", "A"]);
    await api.get("/api/v1/content?view=recent").expect(401);
  });
  it("counts again only 10 minutes after the previous counted open, however often it is opened", async () => {
    const item = await add(); const start = Date.now(); const counts: number[] = [];
    for (const minutes of [0, 6, 9.99, 10, 16, 19, 20]) {
      vi.setSystemTime(start + minutes * minute);
      const { body } = await call("post", `/content/${item._id}/opened`).expect(200);
      expect(body.lastOpenedAt).toBe(new Date().toISOString()); counts.push(body.openCount);
    }
    expect(counts).toEqual([1, 1, 1, 2, 2, 2, 3]);
  });
  it("counts simultaneous opens once", async () => {
    const item = await add();
    await Promise.all(Array.from({ length: 8 }, () => call("post", `/content/${item._id}/opened`).expect(200)));
    expect((await stored(item._id)).openCount).toBe(1);
  });
  it("opening and marking as seen are not edits", async () => {
    const item = await add(); const { updatedAt } = await stored(item._id); vi.setSystemTime(Date.now() + minute);
    await call("post", `/content/${item._id}/opened`).expect(200); await call("post", `/content/${item._id}/triage`).expect(200);
    expect((await stored(item._id)).updatedAt).toEqual(updatedAt);
  });
  it("is limited to 300 per user in 15 minutes", async () => {
    const path = `/content/${new mongoose.Types.ObjectId()}/opened`;
    await spendRateLimit(openedLimiter, owner.user._id.toString(), 299); await call("post", path).expect(404);
    expect((await call("post", path).expect(429)).body.error.code).toBe("rate_limited");
    await call("post", path, (await createUser("other")).token).expect(404);
  });
});
describe("ownership", () => {
  it("hides other users' items on every new endpoint", async () => {
    const item = await add({ sharing: "public" }); const other = await createUser("other"); const before = await stored(item._id);
    for (const action of ["opened", "triage"]) {
      await call("post", `/content/${item._id}/${action}`, other.token).expect(404);
      await call("post", `/content/not-an-id/${action}`).expect(400);
      await api.post(`/api/v1/content/${item._id}/${action}`).expect(401);
    }
    await call("put", `/content/${item._id}`, other.token).send({ intent: "learn" }).expect(404);
    expect(await stored(item._id)).toEqual(before);
    expect(await inbox(other.token)).toEqual([]); expect(await count(other.token)).toBe(0);
    await api.get("/api/v1/content/inbox/count").expect(401); await api.get("/api/v1/content?view=inbox").expect(401);
  });
  it("never publishes intent, why or open history on a shared board", async () => {
    await add({ sharing: "public", intent: "learn", why: "secret reason", openCount: 3, lastOpenedAt: new Date() });
    await models.LinkModel.create({ userId: owner.user._id, hash: "board", share: true });
    const { body } = await api.get("/api/v1/brain/board").expect(200); expect(body.content).toHaveLength(1);
    for (const key of ["intent", "why", "triagedAt", "lastOpenedAt", "openCount", "inInbox"]) expect(body.content[0]).not.toHaveProperty(key);
    expect(JSON.stringify(body)).not.toContain("secret reason");
  });
});
it("filters the library and search by intent, alongside other filters", async () => {
  await add({ title: "note learn", type: "note", intent: "learn" }); await add({ title: "article learn", type: "article", intent: "learn" });
  await add({ title: "note try", type: "note", intent: "try" }); await add({ title: "note none", type: "note" });
  const list = async (path: string) => { const { body } = await call("get", path).expect(200); return titles(body.contents ?? body.searchResults).sort(); };
  expect(await list("/content?intent=learn")).toEqual(["article learn", "note learn"]);
  expect(await list("/content?intent=learn&type=note")).toEqual(["note learn"]);
  expect(await list("/content/search?q=note&intent=try")).toEqual(["note try"]);
  expect(await list("/content/search/note?intent=learn")).toEqual(["note learn"]);
  for (const path of ["/content?intent=later", "/content/search?q=note&intent=later"]) await call("get", path).expect(400);
});
it("exports the new fields", async () => {
  const at = new Date();
  await add({ intent: "reference", why: "tax return", triagedAt: at, lastOpenedAt: at, openCount: 2 });
  const { body } = await call("get", "/export").expect(200);
  expect(body.contents[0]).toMatchObject({ intent: "reference", why: "tax return", triagedAt: at.toISOString(), lastOpenedAt: at.toISOString(), openCount: 2, inInbox: false });
});
