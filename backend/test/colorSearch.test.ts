import { expect, it } from "vitest";
import type { Types } from "mongoose";
import { api, createUser, models } from "./helpers.js";
import { bucketOf, bucketsOf } from "../src/modules/colors/buckets.js";
import { hexToLab } from "../src/modules/colors/lab.js";

let minute = 0;
function add(userId: Types.ObjectId, title: string, colors: [string, number][], fields: object = {}) {
  const palette = colors.map(([hex, weight]) => ({ hex, lab: hexToLab(hex), weight }));
  return models.ContentModel.create({ userId, title, palette, colorBuckets: bucketsOf(palette), paletteStatus: colors.length ? "done" : "none", createdAt: new Date(2026, 0, 1, 0, minute++), ...fields });
}
const get = (token: string, path: string, query: object) => api.get("/api/v1" + path).set("Authorization", token).query(query);
async function titles(token: string, query: object, path = "/content") {
  const { body } = await get(token, path, query).expect(200);
  return (body.contents ?? body.searchResults).map((item: { title: string }) => item.title);
}

it("orders a named color by the weight of the matching color, then newest first", async () => {
  const { user, token } = await createUser();
  await add(user._id, "some", [["#ffffff", 0.7], ["#ff7a00", 0.3]]); await add(user._id, "most", [["#f97316", 0.9]]);
  await add(user._id, "tie, older", [["#ff7a00", 0.5]]); await add(user._id, "tie, newer", [["#ffa500", 0.5], ["#2563eb", 0.5]]);
  await add(user._id, "trace", [["#ffffff", 0.95], ["#ff7a00", 0.05]]); await add(user._id, "blue", [["#2563eb", 1]]); await add(user._id, "no image", []);
  expect(await titles(token, { color: "orange" })).toEqual(["most", "tie, newer", "tie, older", "some"]);
  expect(await titles(token, { color: "white" })).toEqual(["trace", "some"]); expect(await titles(token, { color: "teal" })).toEqual([]);
  expect(await titles(token, {})).toHaveLength(7);
});
it("orders a hex color by weight times closeness, and leaves out colors past the threshold", async () => {
  const { user, token } = await createUser();
  await add(user._id, "close, large", [["#ff7a00", 0.8]]); await add(user._id, "far, larger", [["#ffa500", 1]]); await add(user._id, "close, small", [["#ff7a00", 0.3]]);
  await add(user._id, "red", [["#ff0000", 1]]); await add(user._id, "amber", [["#ffbf00", 1]]); await add(user._id, "trace", [["#ffffff", 0.95], ["#ff7a00", 0.05]]);
  // #ffa500 is 14.4 away, so its closeness is 0.2: a smaller but exact match goes first. Red is 19.3 away.
  for (const color of ["#ff7a00", "#FF7A00"]) expect(await titles(token, { color })).toEqual(["close, large", "close, small", "far, larger"]);
  // Near the edge of a bucket, neighbouring buckets are searched too.
  await add(user._id, "dark orange", [["#c2410c", 1]]); expect(bucketOf(hexToLab("#a8400f"))).toBe("brown"); expect((await titles(token, { color: "#a8400f" }))[0]).toBe("dark orange");
});
it("shows only the caller's items, in lists and in search", async () => {
  const { user, token } = await createUser(), other = await createUser("other");
  await add(user._id, "mine", [["#ff7a00", 0.4]]); await add(other.user._id, "mine too", [["#ff7a00", 1]], { sharing: "public" });
  for (const color of ["orange", "#ff7a00"]) { expect(await titles(token, { color })).toEqual(["mine"]); expect(await titles(token, { q: "mine", color }, "/content/search")).toEqual(["mine"]); }
  await api.get("/api/v1/content?color=orange").expect(401);
});
it.each(["beige", "", "ff7a00", "#ff7a0", "#gggggg", "orange,red", "$ne"])("rejects the color %j", async color => {
  const { token } = await createUser();
  for (const [path, query] of [["/content", {}], ["/content/search", { q: "word" }]] as const) expect((await get(token, path, { ...query, color }).expect(400)).body.error.code).toBe("validation");
  await api.get("/api/v1/content?color=red&color=blue").set("Authorization", token).expect(400);
});
it("combines with the type, intent, view and star filters", async () => {
  const { user, token } = await createUser(), orange: [string, number][] = [["#ff7a00", 0.5]];
  await add(user._id, "photo article", orange, { type: "article", triagedAt: new Date() }); const starred = await add(user._id, "photo image", orange, { type: "image", intent: "learn", triagedAt: new Date() });
  await add(user._id, "photo archived", orange, { archivedAt: new Date() }); await add(user._id, "photo inbox", orange, { createdAt: new Date() }); await add(user._id, "photo blue", [["#2563eb", 1]], { type: "image", intent: "learn" });
  await models.StarModel.create({ userId: user._id, contentId: starred._id });
  for (const color of ["orange", "#ff7a00"]) {
    expect(await titles(token, { color, type: "image" })).toEqual(["photo image"]); expect(await titles(token, { color, intent: "learn" })).toEqual(["photo image"]);
    expect(await titles(token, { color, view: "archived" })).toEqual(["photo archived"]); expect(await titles(token, { color, view: "inbox" })).toEqual(["photo inbox"]);
    expect(await titles(token, { q: "photo", color, starred: "true" }, "/content/search")).toEqual(["photo image"]); expect(await titles(token, { q: "photo", color, type: "article" }, "/content/search")).toEqual(["photo article"]);
    expect((await titles(token, { q: "photo", color }, "/content/search")).sort()).toEqual(["photo archived", "photo article", "photo image", "photo inbox"]);
  }
  expect((await get(token, "/content", { color: "orange", type: "image" })).body.starredIds).toEqual([starred._id.toString()]);
});
it("pages through every match once, in order, and refuses a cursor from another list", async () => {
  const { user, token } = await createUser();
  for (let i = 0; i < 7; i++) await add(user._id, `item ${i}`, [["#ff7a00", i % 2 ? 0.5 : 0.2 + i / 100]]);
  const all = await titles(token, { color: "orange" }), seen: string[] = []; expect(all).toHaveLength(7);
  let cursor: string | null = null;
  do { const { body } = await get(token, "/content", { color: "orange", limit: 2, ...(cursor ? { cursor } : {}) }).expect(200); seen.push(...body.contents.map((item: { title: string }) => item.title)); cursor = body.nextCursor; } while (cursor);
  expect(seen).toEqual(all);
  const plain = (await get(token, "/content", { limit: 2 })).body.nextCursor; await get(token, "/content", { color: "orange", cursor: plain }).expect(400);
});
it("uses the color index", async () => {
  const { user } = await createUser(); await add(user._id, "one", [["#ff7a00", 1]]);
  const plan = await models.ContentModel.find({ userId: user._id, archivedAt: null, colorBuckets: { $in: ["orange"] } }).sort({ createdAt: -1 }).explain("queryPlanner");
  const winning = JSON.stringify(plan.queryPlanner.winningPlan); expect(winning).toContain("content_owner_colors_created"); expect(winning).not.toContain('"SORT"');
});
it("exports palettes in full, returns them to the owner, and keeps them off public boards", async () => {
  const { user, token } = await createUser(); await add(user._id, "shared", [["#ff7a00", 0.6], ["#ffffff", 0.4]], { sharing: "public", paletteSource: "upload" }); await add(user._id, "note", []);
  const contents = (await get(token, "/export", {}).expect(200)).body.contents;
  expect(contents[1]).toMatchObject({ palette: [{ hex: "#ff7a00", weight: 0.6, lab: hexToLab("#ff7a00") }, { hex: "#ffffff" }], colorBuckets: ["orange", "white"], paletteStatus: "done", paletteSource: "upload" });
  expect(contents[0]).toMatchObject({ palette: [], colorBuckets: [], paletteStatus: "none", paletteSource: null });
  expect((await get(token, "/content", { color: "orange" })).body.contents[0].palette).toEqual([{ hex: "#ff7a00", weight: 0.6 }, { hex: "#ffffff", weight: 0.4 }]);
  await models.LinkModel.create({ userId: user._id, hash: "colors", share: true });
  const board = (await api.get("/api/v1/brain/colors").expect(200)).body.content; expect(board).toHaveLength(1); expect(board[0]).not.toHaveProperty("palette");
});
