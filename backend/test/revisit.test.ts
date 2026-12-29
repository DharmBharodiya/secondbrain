import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { api, createUser, models, spendRateLimit } from "./helpers.js";
import { revisitLimiter } from "../src/middlewares/rateLimits.js";
import { createRevisitService } from "../src/modules/revisit/service.js";
import { encodeVector } from "../src/modules/search/vectors.js";
import { signToken } from "../src/utils/tokens.js";
import type { RevisitToday } from "../src/shared/revisit.js";

const day = 86400000, start = new Date("2026-12-28T09:00:00Z");
type Session = Awaited<ReturnType<typeof createUser>>;
let owner: Session;
// The clock is fixed in the past or future, so MongoDB must not expire lists by the real time.
beforeAll(async () => { await models.RevisitDayModel.collection.dropIndex("revisit_days_ttl"); });
// Only Date moves; database and network timers stay real.
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"], now: start }); owner = await createUser(); });
afterEach(() => { vi.useRealTimers(); });
const call = (method: "get" | "post" | "put" | "delete", path: string, token = owner.token) => api[method]("/api/v1" + path).set("Authorization", token);
const today = async (token = owner.token): Promise<RevisitToday> => (await call("get", "/revisit/today", token).expect(200)).body;
const titles = (list: RevisitToday) => list.entries.map(entry => entry.item.displayTitle);
const daysAgo = (days: number) => new Date(start.getTime() - days * day);
let types = 0;
const allTypes = ["youtube", "twitter", "instagram", "article", "spotify", "note", "quote", "pinterest", "image"];
const add = (title: string, fields: Record<string, unknown> = {}, userId = owner.user._id) =>
  models.ContentModel.create({ title, userId, type: allTypes[types++ % allTypes.length], createdAt: daysAgo(20), ...fields });
const stored = async (id: unknown) => (await models.ContentModel.findById(id).lean())!;

describe("today's list", () => {
  it("returns card fields, reasons and the time of the next list, and marks items as shown without editing them", async () => {
    const item = await add("Ramen", { intent: "try", notes: "private note", meta: { siteName: "Pantry", thumbnailUrl: "https://a.example/t.png" }, link: "https://a.example/1", type: "article" });
    const { updatedAt } = await stored(item._id); const list = await today();
    expect(list).toEqual({ enabled: true, date: "2026-12-28", remaining: 1, nextListAt: "2026-12-29T00:00:00.000Z", entries: [{
      item: { id: String(item._id), displayTitle: "Ramen", type: "article", thumbnail: "https://a.example/t.png", siteName: "Pantry", link: "https://a.example/1" },
      reasonCode: "try_unopened", reason: "You saved this to try 20 days ago and haven't opened it", action: null, opened: false,
    }] });
    expect(await stored(item._id)).toMatchObject({ lastRevisitShownAt: start, updatedAt });
  });
  it("stays the same all day and changes the next day", async () => {
    for (let i = 0; i < 9; i++) await add(`Item ${i}`, { intent: "try", createdAt: daysAgo(30 - i) });
    const first = await today(); expect(titles(first)).toEqual(["Item 0", "Item 1", "Item 2", "Item 3", "Item 4"]);
    await add("Older", { intent: "try", createdAt: daysAgo(300) }); await call("put", "/user/revisit").send({ revisitPerDay: 3 }).expect(200);
    vi.setSystemTime("2026-12-28T23:59:59Z"); expect(await today()).toEqual(first);
    vi.setSystemTime("2026-12-29T00:00:00Z"); const second = await today();
    expect(second.date).toBe("2026-12-29"); expect(titles(second)).toEqual(["Older", "Item 5", "Item 6"]);
  });
  it("makes one list when two requests arrive together", async () => {
    for (let i = 0; i < 5; i++) await add(`Item ${i}`, { intent: "try" });
    const lists = await Promise.all(Array.from({ length: 6 }, () => today()));
    for (const list of lists) expect(titles(list)).toEqual(titles(lists[0]!));
    expect(await models.RevisitDayModel.countDocuments()).toBe(1);
  });
  it("starts the day at midnight in the user's time zone", async () => {
    await call("put", "/user/revisit").send({ timeZone: "Asia/Kolkata" }).expect(200);
    vi.setSystemTime("2026-12-28T18:29:59Z"); expect(await today()).toMatchObject({ date: "2026-12-28", nextListAt: "2026-12-28T18:30:00.000Z" });
    vi.setSystemTime("2026-12-28T18:30:00Z"); expect(await today()).toMatchObject({ date: "2026-12-29", nextListAt: "2026-12-29T18:30:00.000Z" });
    await call("put", "/user/revisit").send({ timeZone: "America/Los_Angeles" }).expect(200);
    expect(await today()).toMatchObject({ date: "2026-12-28", nextListAt: "2026-12-29T08:00:00.000Z" });
  });
  it("uses Echoes to relate items to a recent save, with the same threshold and dismissals", async () => {
    const vector = (similarity: number) => encodeVector(new Float32Array([similarity, Math.sqrt(1 - similarity ** 2), 0]));
    const embed = (contentId: unknown, similarity: number) => models.EmbeddingModel.create({ userId: owner.user._id, contentId, model: "test-embedding", dims: 3, inputHash: "x", vector: vector(similarity) });
    const recent = await add("New bread", { createdAt: daysAgo(1) }); await embed(recent._id, 1);
    const near = await add("Old bread"); await embed(near._id, 0.95); const far = await add("Taxes"); await embed(far._id, 0.3);
    const dismissed = await add("Not bread"); await embed(dismissed._id, 0.9);
    await call("post", `/content/${recent._id}/echoes/${dismissed._id}/dismiss`).expect(200);
    expect((await today()).entries).toMatchObject([{ item: { displayTitle: "Old bread" }, reasonCode: "related_recent", reason: 'Related to "New bread", which you saved yesterday' }]);
    // The reason stops naming an item once it is deleted.
    await call("delete", `/content/${recent._id}`).expect(200);
    expect((await today()).entries[0]!.reason).toBe("Related to something you saved recently");
  });
  it("never calls Echoes for older items, and works without it", async () => {
    await add("Old", { intent: "learn" }); const readEchoes = vi.fn(async () => null);
    const list = await createRevisitService({ readEchoes })(owner.user._id);
    expect(titles(list!)).toEqual(["Old"]); expect(readEchoes).not.toHaveBeenCalled();
  });
  it("leaves out deleted items", async () => {
    const gone = await add("Gone", { intent: "try" }); await add("Kept", { intent: "try" }); expect((await today()).remaining).toBe(2);
    await call("delete", `/content/${gone._id}`).expect(200);
    const list = await today(); expect(titles(list)).toEqual(["Kept"]); expect(list.remaining).toBe(1);
    expect((await models.RevisitDayModel.findOne().lean())!.entries).toHaveLength(1);
  });
  it("is empty and stores nothing while Revisit is off", async () => {
    const item = await add("Item", { intent: "try" }); await call("put", "/user/revisit").send({ revisitEnabled: false }).expect(200);
    expect(await today()).toMatchObject({ enabled: false, entries: [], remaining: 0 });
    expect(await models.RevisitDayModel.countDocuments()).toBe(0); expect((await stored(item._id)).lastRevisitShownAt).toBeNull();
  });
});

describe("actions", () => {
  const act = (id: unknown, action: string, token = owner.token) => call("post", `/revisit/${id}/${action}`, token);
  const fields = async (id: unknown) => {
    const { revisitDoneAt, revisitSnoozeCount, nextRevisitAt, archivedAt } = await stored(id);
    return { revisitDoneAt, revisitSnoozeCount, nextRevisitAt, archivedAt };
  };
  const untouched = { revisitDoneAt: null, revisitSnoozeCount: null, nextRevisitAt: null, archivedAt: null };
  const at = (days: number) => new Date(Date.now() + days * day);

  it("done, later and let go each set their own field, leave the list in place, and are not edits", async () => {
    const [done, later, letgo] = [await add("Done", { intent: "try" }), await add("Later", { intent: "try" }), await add("Let go", { intent: "try" })];
    const { updatedAt } = await stored(done._id); expect((await today()).remaining).toBe(3); vi.setSystemTime(start.getTime() + 60000);
    expect((await act(done._id, "done").expect(200)).body.message).toBe("Marked as done. It won't come back in Revisit.");
    expect((await act(later._id, "later").expect(200)).body.message).toBe("Coming back in 3 days.");
    expect((await act(letgo._id, "letgo").expect(200)).body.message).toBe("Moved to Archived.");
    expect(await fields(done._id)).toEqual({ ...untouched, revisitDoneAt: at(0) });
    expect(await fields(later._id)).toEqual({ ...untouched, revisitSnoozeCount: 1, nextRevisitAt: at(3) });
    expect(await fields(letgo._id)).toEqual({ ...untouched, archivedAt: at(0) });
    const list = await today(); expect(list.remaining).toBe(0);
    expect(list.entries.map(entry => [entry.item.displayTitle, entry.action])).toEqual(expect.arrayContaining([["Done", "done"], ["Later", "later"], ["Let go", "letgo"]]));
    expect((await stored(done._id)).updatedAt).toEqual(updatedAt);
  });
  it("let go keeps a public item public, on the board too, and says so", async () => {
    const [shared, hidden] = [await add("Shared", { intent: "try", sharing: "public" }), await add("Hidden", { intent: "try", sharing: "private" })]; await today();
    await models.LinkModel.create({ userId: owner.user._id, hash: "board", share: true });
    expect((await act(shared._id, "done").expect(200)).body).not.toHaveProperty("onPublicBoard");
    expect((await act(shared._id, "letgo").expect(200)).body).toEqual({ message: "Moved to Archived.", onPublicBoard: true });
    expect((await act(hidden._id, "letgo").expect(200)).body).toEqual({ message: "Moved to Archived." });
    const board = async () => (await api.get("/api/v1/brain/board").expect(200)).body.content.map((item: { title: string }) => item.title);
    expect((await stored(shared._id)).sharing).toBe("public"); expect(await board()).toEqual(["Shared"]);
    await call("put", `/content/${shared._id}/visibility`).send({ sharing: "private" }).expect(200);
    expect(await board()).toEqual([]); expect((await stored(shared._id)).archivedAt).not.toBeNull();
    // Undo is about the list only: what was made private stays private.
    expect((await act(shared._id, "undo").expect(200)).body).toEqual({ message: "Back on today's list." }); expect((await stored(shared._id)).sharing).toBe("private");
  });
  it.each([["never set up", null], ["turned off", false], ["turned on", true]] as const)("mentions the public board only when it is shared: %s", async (_name, share) => {
    const item = await add("Shared", { intent: "try", sharing: "public" }); await today();
    if (share !== null) await models.LinkModel.create({ userId: owner.user._id, hash: "board", share });
    // Someone else's board does not count.
    const other = await createUser("other"); await models.LinkModel.create({ userId: other.user._id, hash: "theirs", share: true });
    expect((await act(item._id, "letgo").expect(200)).body).toEqual({ message: "Moved to Archived.", ...(share ? { onPublicBoard: true } : {}) });
    expect((await stored(item._id)).sharing).toBe("public");
  });
  it.each([
    ["trails only", false, 2, { publicTrailCount: 2 }], ["the board only", true, 0, { onPublicBoard: true }],
    ["both", true, 1, { onPublicBoard: true, publicTrailCount: 1 }], ["neither", false, 0, {}],
  ] as const)("says where a let go item can still be seen: %s", async (_name, share, published, expected) => {
    const item = await add("Shared", { intent: "try", sharing: "public" }); await today(); const userId = owner.user._id, steps = [{ contentId: item._id }];
    await models.LinkModel.create({ userId, hash: "board", share });
    // Private trails, trails without the item and other people's trails do not count.
    const other = await createUser("other");
    await models.TrailModel.create([
      ...Array.from({ length: published }, (_, index) => ({ userId, title: "Public", slug: `public-${index}`, visibility: "public", steps })),
      { userId, title: "Private", slug: "private", steps }, { userId, title: "Without it", slug: "without", visibility: "public" }, { userId: other.user._id, title: "Theirs", slug: "theirs", visibility: "public", steps },
    ]);
    for (const action of ["done", "later"]) for (const key of ["onPublicBoard", "publicTrailCount"]) expect((await act(item._id, action).expect(200)).body).not.toHaveProperty(key);
    expect((await act(item._id, "letgo").expect(200)).body).toEqual({ message: "Moved to Archived.", ...expected });
    // Undone, made private and let go again, it can be seen nowhere.
    expect((await act(item._id, "undo").expect(200)).body).toEqual({ message: "Back on today's list." });
    await call("put", `/content/${item._id}/visibility`).send({ sharing: "private" }).expect(200);
    expect((await act(item._id, "letgo").expect(200)).body).toEqual({ message: "Moved to Archived." });
  });
  it("later waits 3, 7, 14 and then always 30 days, and brings the item back when the wait ends", async () => {
    const item = await add("Item", { intent: "try" });
    for (const [index, days] of [3, 7, 14, 30, 30].entries()) {
      expect(titles(await today())).toEqual(["Item"]);
      expect((await act(item._id, "later").expect(200)).body.message).toBe(`Coming back in ${days} days.`);
      expect(await fields(item._id)).toMatchObject({ revisitSnoozeCount: index + 1, nextRevisitAt: at(days) });
      vi.setSystemTime(at(days - 1)); owner.token = signToken(String(owner.user._id), 0); expect(titles(await today())).toEqual([]); vi.setSystemTime(at(1));
      owner.token = signToken(String(owner.user._id), 0); // Sessions last less than the longest wait.
    }
  });
  it("undo takes back each action, and restores an earlier snooze", async () => {
    const item = await add("Item", { intent: "try", revisitSnoozeCount: 2, nextRevisitAt: daysAgo(1) }); await today();
    const before = await fields(item._id);
    for (const action of ["done", "later", "letgo"]) {
      await act(item._id, action).expect(200); expect(await fields(item._id)).not.toEqual(before);
      await act(item._id, "undo").expect(200); expect(await fields(item._id)).toEqual(before);
      expect(await today()).toMatchObject({ remaining: 1, entries: [{ action: null }] });
    }
    await act(item._id, "undo").expect(200); expect(await fields(item._id)).toEqual(before);
  });
  it("a repeated action counts once, and another action replaces it", async () => {
    const item = await add("Item", { intent: "try" }); await today();
    await act(item._id, "later").expect(200); const once = await fields(item._id);
    vi.setSystemTime(start.getTime() + 60000); await act(item._id, "later").expect(200); expect(await fields(item._id)).toEqual(once);
    await act(item._id, "letgo").expect(200); expect(await fields(item._id)).toEqual({ ...untouched, archivedAt: new Date() });
    await act(item._id, "undo").expect(200); expect(await fields(item._id)).toEqual(untouched);
  });
  it("still works on yesterday's list after midnight, but not on older ones", async () => {
    const [one, two] = [await add("One", { intent: "try" }), await add("Two", { intent: "try" })]; await today();
    vi.setSystemTime("2026-12-29T00:01:00Z"); await act(one._id, "done").expect(200);
    vi.setSystemTime("2026-12-30T00:01:00Z"); await act(two._id, "done").expect(404); expect(await fields(two._id)).toEqual(untouched);
  });
  it("opening an item records it and keeps it waiting for a decision", async () => {
    const item = await add("Item", { intent: "try" }); await today(); vi.setSystemTime(start.getTime() + 60000);
    await call("post", `/content/${item._id}/opened`).expect(200);
    expect(await today()).toMatchObject({ remaining: 1, entries: [{ opened: true, action: null }] });
  });
  it("only work on items that are on the caller's list", async () => {
    const item = await add("Not listed"); await today();
    for (const action of ["done", "later", "letgo", "undo"]) { await act(item._id, action).expect(404); await act("not-an-id", action).expect(400); }
    await act(item._id, "opened").expect(404); expect(await fields(item._id)).toEqual(untouched);
  });
});

describe("archived items", () => {
  const list = async (path: string) => { const { body } = await call("get", path).expect(200); return (body.contents ?? body.searchResults ?? body.starredPosts.map((post: { contentId: unknown }) => post.contentId)) as { title: string; archivedAt: string | null }[]; };
  const names = async (path: string) => (await list(path)).map(item => item.title).sort();

  it("leave the Library, Starred and Inbox, stay in search and recents, and can be listed and restored", async () => {
    const item = await add("Pottery archived", { type: "note", intent: "learn", archivedAt: start, lastOpenedAt: start }); await add("Pottery kept", { type: "note" });
    await add("Pottery unsorted", { createdAt: daysAgo(1), archivedAt: start });
    for (const { _id } of await models.ContentModel.find().lean()) await models.StarModel.create({ userId: owner.user._id, contentId: _id });
    expect(await names("/content")).toEqual(["Pottery kept"]); expect(await names("/star")).toEqual(["Pottery kept"]);
    expect(await names("/content?view=inbox")).toEqual([]); expect((await call("get", "/content/inbox/count")).body.count).toBe(0);
    expect(await names("/content?view=archived")).toEqual(["Pottery archived", "Pottery unsorted"]);
    expect(await names("/content?view=archived&intent=learn&type=note")).toEqual(["Pottery archived"]);
    expect(await names("/content/search?q=pottery")).toHaveLength(3); expect(await names("/content?view=recent")).toEqual(["Pottery archived"]);
    expect((await list("/content/search?q=archived"))[0]).toMatchObject({ archivedAt: start.toISOString(), inInbox: false });
    expect((await call("post", `/content/${item._id}/restore`).expect(200)).body.message).toBe("Back in your Library.");
    expect(await names("/content")).toEqual(["Pottery archived", "Pottery kept"]); expect((await list("/content?intent=learn"))[0]!.archivedAt).toBeNull();
  });
  it("are not echoes, and do not use up the places of other items", async () => {
    const embed = (contentId: unknown, x: number) => models.EmbeddingModel.create({ userId: owner.user._id, contentId, model: "test-embedding", dims: 3, inputHash: "x", vector: encodeVector(new Float32Array([x, Math.sqrt(1 - x * x), 0])) });
    const main = await add("Main"); await embed(main._id, 1);
    for (let i = 0; i < 15; i++) await embed((await add(`Archived ${i}`, { archivedAt: start }))._id, 0.99);
    await embed((await add("Kept"))._id, 0.9);
    const { body } = await call("get", `/content/${main._id}/echoes`).expect(200);
    expect(body.echoes.map((echo: { item: { displayTitle: string } }) => echo.item.displayTitle)).toEqual(["Kept"]);
  });
  it("are marked as archived in saved Ask answers", async () => {
    const [kept, archived] = [await add("Kept"), await add("Archived", { archivedAt: start })];
    const conversation = await models.ConversationModel.create({ userId: owner.user._id, title: "Q", messages: [{ role: "assistant", content: "A [1] [2]", citations: [{ n: 1, itemId: kept._id }, { n: 2, itemId: archived._id }] }] });
    const { body } = await call("get", `/ask/conversations/${conversation._id}`).expect(200);
    const [first, second] = body.conversation.messages[0].citations;
    expect(first.item).not.toHaveProperty("archived"); expect(second.item.archived).toBe(true);
  });
  it("never reveal Revisit fields on a shared board", async () => {
    await add("Public", { sharing: "public", revisitDoneAt: start, nextRevisitAt: start, revisitSnoozeCount: 1, lastRevisitShownAt: start });
    await models.LinkModel.create({ userId: owner.user._id, hash: "board", share: true });
    const { body } = await api.get("/api/v1/brain/board").expect(200); expect(body.content).toHaveLength(1);
    for (const key of ["archivedAt", "revisitDoneAt", "nextRevisitAt", "revisitSnoozeCount", "lastRevisitShownAt"]) expect(body.content[0]).not.toHaveProperty(key);
  });
});

it("every endpoint requires a session, and hides other users' items and lists", async () => {
  const item = await add("Mine", { intent: "try" }); await today(); const other = await createUser("other"); const before = await stored(item._id);
  // Even if the item somehow ended up on the other user's stored list.
  await models.RevisitDayModel.create({ userId: other.user._id, date: "2026-12-28", createdAt: start, entries: [{ contentId: item._id, reasonCode: "try_unopened", reasonText: "x" }] });
  expect(await today(other.token)).toMatchObject({ entries: [], remaining: 0 });
  const paths = [...["done", "later", "letgo", "undo"].map(action => `/revisit/${item._id}/${action}`), `/content/${item._id}/restore`];
  for (const path of paths) { await api.post("/api/v1" + path).expect(401); if (!path.endsWith("undo")) await call("post", path, other.token).expect(404); }
  await api.get("/api/v1/revisit/today").expect(401); await api.put("/api/v1/user/revisit").send({ revisitPerDay: 3 }).expect(401);
  await call("put", "/user/revisit", other.token).send({ revisitPerDay: 3 }).expect(200);
  expect((await call("get", "/user")).body.user.revisitPerDay).toBe(5);
  expect(await stored(item._id)).toEqual(before); expect((await today()).entries[0]!.action).toBeNull();
});
it("exports the Revisit fields and settings", async () => {
  await add("Item", { revisitDoneAt: start, revisitSnoozeCount: 2, nextRevisitAt: start, lastRevisitShownAt: start, archivedAt: start });
  await call("put", "/user/revisit").send({ revisitEnabled: false, revisitPerDay: 3, timeZone: "Asia/Kolkata" }).expect(200);
  const { body } = await call("get", "/export").expect(200), at = start.toISOString();
  expect(body.profile).toMatchObject({ revisitEnabled: false, revisitPerDay: 3, timeZone: "Asia/Kolkata" });
  expect(body.contents[0]).toMatchObject({ revisitDoneAt: at, revisitSnoozeCount: 2, nextRevisitAt: at, lastRevisitShownAt: at, archivedAt: at });
});
it("limits requests to 120 per user per minute", async () => {
  await spendRateLimit(revisitLimiter, String(owner.user._id), 120);
  await call("get", "/revisit/today").expect(429); await call("get", "/revisit/today", (await createUser("other")).token).expect(200);
});
