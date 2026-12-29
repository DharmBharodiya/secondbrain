import { beforeEach, expect, it } from "vitest";
import { api, createUser, models, spendRateLimit } from "./helpers.js";
import { trailsLimiter } from "../src/middlewares/rateLimits.js";
import { publicContentDTOSchema } from "../src/shared/contentSchema.js";
import type { Trail } from "../src/shared/trails.js";

type Session = Awaited<ReturnType<typeof createUser>>;
let owner: Session, other: Session, items: string[], foreign: string;
const secrets = { intent: "learn", why: "SECRET-WHY", openCount: 7, lastOpenedAt: new Date("2026-03-03"), triagedAt: new Date("2026-03-04") };
const save = async (session: Session, title: string, sharing: string, extra = {}) =>
  String((await models.ContentModel.create({ title, type: "note", notes: `Notes of ${title}`, userId: session.user._id, sharing, ...secrets, ...extra }))._id);
beforeEach(async () => {
  owner = await createUser(); other = await createUser("other");
  items = [await save(owner, "One", "public"), await save(owner, "Two", "public"), await save(owner, "HIDDEN-Three", "private")];
  foreign = await save(other, "FOREIGN", "public");
});
type Method = "get" | "post" | "put" | "patch" | "delete";
const call = (method: Method, path: string, body?: object, session: Session | null = owner) => {
  const request = api[method]("/api/v1" + path);
  if (session) void request.set("Authorization", session.token);
  return body ? request.send(body) : request;
};
const steps = (...ids: string[]) => ids.map((contentId, index) => ({ contentId, note: `Note ${index}` }));
const create = async (ids: string[] = items.slice(0, 2), title = "Bread") => (await call("post", "/trails", { title, description: "All *about* bread", steps: steps(...ids) }).expect(201)).body.trail as Trail;
const read = async (id: string) => (await call("get", `/trails/${id}`).expect(200)).body.trail as Trail;
const order = (trail: Trail) => trail.steps.map(step => step.contentId);
const setVisibility = (id: string, visibility: string, extra = {}) => call("put", `/trails/${id}/visibility`, { visibility, ...extra });
const visit = (slug: string) => call("get", `/public/trails/${slug}`, undefined, null);
const sharingOf = async (id: string) => (await models.ContentModel.findById(id).lean())!.sharing;
const missing = "0123456789abcdef01234567";

it("creates, lists, reads, changes and deletes trails, private by default", async () => {
  const trail = await create();
  expect(trail).toMatchObject({ title: "Bread", description: "All *about* bread", visibility: "private", stepCount: 2, publishedAt: null });
  expect(trail.steps[0]).toEqual({ contentId: items[0], note: "Note 0", sharing: "public", item: { id: items[0], displayTitle: "One", type: "note", thumbnail: "", siteName: "", link: "" } });
  const empty = (await call("post", "/trails", { title: "  Empty  " }).expect(201)).body.trail as Trail;
  expect(empty).toMatchObject({ title: "Empty", description: "", steps: [] });
  const changed = (await call("patch", `/trails/${trail.id}`, { title: "Sourdough" }).expect(200)).body.trail as Trail;
  expect(changed).toMatchObject({ title: "Sourdough", description: "All *about* bread", slug: trail.slug }); expect(await read(trail.id)).toEqual(changed);
  await call("patch", `/trails/${trail.id}`, { description: "" }).expect(200); expect((await read(trail.id)).description).toBe("");
  const { trails } = (await call("get", "/trails").expect(200)).body;
  expect(trails.map((row: Trail) => [row.title, row.stepCount])).toEqual([["Sourdough", 2], ["Empty", 0]]); expect(trails[0]).not.toHaveProperty("steps");
  await call("delete", `/trails/${trail.id}`).expect(200); await call("get", `/trails/${trail.id}`).expect(404);
});
it.each<[Method, string, object?]>([
  ["get", ""], ["patch", "", { title: "Taken" }], ["delete", ""], ["put", "/steps", { steps: [] }], ["put", "/visibility", { visibility: "public" }], ["put", "/visibility", { visibility: "private" }],
])("%s /trails/:id%s is for the owner only", async (method, path, body) => {
  const { id } = await create(); const before = await models.TrailModel.findById(id).lean();
  const denied = await call(method, `/trails/${id}${path}`, body, other).expect(404);
  // The same answer as for a trail that does not exist.
  expect((await call(method, `/trails/${missing}${path}`, body).expect(404)).body).toEqual(denied.body);
  await call(method, `/trails/${id}${path}`, body, null).expect(401); await call(method, `/trails/nonsense${path}`, body).expect(400);
  expect(await models.TrailModel.findById(id).lean()).toEqual(before);
});
it("lists only the caller's trails, and needs a session to list and create", async () => {
  await create(); expect((await call("get", "/trails", undefined, other).expect(200)).body).toEqual({ trails: [] });
  await call("get", "/trails", undefined, null).expect(401); await call("post", "/trails", { title: "x" }, null).expect(401);
});
it("rejects invalid titles, descriptions and unknown fields", async () => {
  for (const body of [{}, { title: " " }, { title: "x".repeat(101) }, { title: "x", description: "x".repeat(2001) }, { title: "x", slug: "mine" }, { title: "x", visibility: "public" }, { title: { $ne: "" } }]) await call("post", "/trails", body).expect(400);
  expect(await models.TrailModel.countDocuments()).toBe(0);
  const { id, slug } = (await call("post", "/trails", { title: "x".repeat(100), description: "x".repeat(2000) }).expect(201)).body.trail;
  for (const body of [{}, { title: "" }, { description: null }, { slug: "mine" }, { visibility: "public" }, { userId: missing }]) await call("patch", `/trails/${id}`, body).expect(400);
  expect(await read(id)).toMatchObject({ slug, visibility: "private" });
});

it("replaces the whole ordered list of steps", async () => {
  const { id } = await create();
  const reordered = (await call("put", `/trails/${id}/steps`, { steps: [{ contentId: items[2] }, { contentId: items[0], note: "Kept" }] }).expect(200)).body.trail as Trail;
  expect(order(reordered)).toEqual([items[2], items[0]]); expect(reordered.steps.map(step => step.note)).toEqual(["", "Kept"]); expect(await read(id)).toEqual(reordered);
  await call("put", `/trails/${id}/steps`, { steps: [] }).expect(200); expect((await read(id)).steps).toEqual([]);
});
it("rejects foreign, missing, repeated and malformed steps without changing the list", async () => {
  const { id } = await create(); const before = await read(id);
  for (const unknown of [foreign, missing]) {
    const { error } = (await call("put", `/trails/${id}/steps`, { steps: steps(items[1]!, unknown) }).expect(400)).body;
    expect(error).toEqual({ code: "unknown_items", message: "Some of these items are not in your archive.", fields: [unknown] });
    await call("post", "/trails", { title: "x", steps: steps(unknown) }).expect(400);
  }
  for (const list of [steps(items[0]!, items[0]!), steps(items[0]!, items[0]!.toUpperCase()), steps("nonsense"), [{ contentId: items[0], note: "x".repeat(1001) }], [{ contentId: { $ne: null } }], [{ contentId: items[0], extra: 1 }], "all", undefined]) {
    expect((await call("put", `/trails/${id}/steps`, { steps: list }).expect(400)).body.error.code).toBe("validation");
  }
  expect(await read(id)).toEqual(before); expect(await models.TrailModel.countDocuments()).toBe(1);
});
it("holds 50 steps with full notes in any script, and not one more", async () => {
  const { id } = await create();
  const rows = await models.ContentModel.insertMany(Array.from({ length: 51 }, (_, index) => ({ title: `Item ${index}`, userId: owner.user._id })));
  const full = rows.map(row => ({ contentId: String(row._id), note: "अ".repeat(1000) }));
  await call("put", `/trails/${id}/steps`, { steps: full }).expect(400);
  await call("put", `/trails/${id}/steps`, { steps: full.slice(0, 50) }).expect(200); expect((await read(id)).stepCount).toBe(50);
});

it("gives each trail its own unguessable link that stays the same", async () => {
  const slugs = (await Promise.all(Array.from({ length: 30 }, () => create([], "Same title")))).map(trail => trail.slug);
  expect(new Set(slugs).size).toBe(30);
  // 16 random bytes, and nothing taken from the title, owner or ID.
  for (const slug of slugs) { expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/); expect(Buffer.from(slug, "base64url")).toHaveLength(16); }
  await expect(models.TrailModel.create({ userId: owner.user._id, title: "Copy", slug: slugs[0]! })).rejects.toMatchObject({ code: 11000 });
  const { id, slug } = await create(); for (const value of ["public", "private", "public"]) expect((await setVisibility(id, value).expect(200)).body.trail.slug).toBe(slug);
});

it("publishes, repeats without effect, and takes the trail down again", async () => {
  const { id, slug } = await create();
  expect((await visit(slug).expect(403)).body.error).toEqual({ code: "trail_private", message: "This trail is private." });
  const published = (await setVisibility(id, "public").expect(200)).body.trail as Trail;
  expect(published.visibility).toBe("public"); expect(published.publishedAt).toBeTruthy();
  expect((await setVisibility(id, "public").expect(200)).body.trail).toEqual(published); await visit(slug).expect(200);
  expect((await setVisibility(id, "private").expect(200)).body.trail).toMatchObject({ visibility: "private", publishedAt: null }); await visit(slug).expect(403);
  for (const body of [{}, { visibility: "Public" }, { visibility: true }]) await call("put", `/trails/${id}/visibility`, body).expect(400);
  for (const unknown of ["nonsense", "A".repeat(22), "A".repeat(500), "%24ne"]) expect((await visit(unknown).expect(404)).body.error.code).toBe("not_found");
});
it("refuses to publish private items and names them", async () => {
  const { id, slug } = await create(items);
  const { error } = (await setVisibility(id, "public").expect(409)).body;
  expect(error).toEqual({ code: "private_items", message: "1 item is private: HIDDEN-Three. A trail can be published only when all its items are public.", fields: [{ id: items[2], displayTitle: "HIDDEN-Three" }] });
  expect((await read(id)).visibility).toBe("private"); expect(await sharingOf(items[2]!)).toBe("private"); await visit(slug).expect(403);
});
it("treats an item saved before visibility existed as private", async () => {
  await models.ContentModel.updateOne({ _id: items[0] }, { $unset: { sharing: 1 } });
  const { id } = await create(); await setVisibility(id, "public").expect(409);
});
it("makes exactly the confirmed items public while publishing, or changes nothing", async () => {
  const second = await save(owner, "HIDDEN-Four", "private"), outside = await save(owner, "Not in the trail", "private");
  await models.ContentModel.updateOne({ _id: foreign }, { sharing: "private" });
  const { id } = await create([...items, second]);
  // The owner agreed to one item, but another has become private since.
  const { fields } = (await setVisibility(id, "public", { makePublic: [items[2]] }).expect(409)).body.error;
  expect(fields.map((item: { id: string }) => item.id)).toEqual([items[2], second]); expect(await sharingOf(items[2]!)).toBe("private");
  const { trail } = (await setVisibility(id, "public", { makePublic: [items[2], second, outside, foreign] }).expect(200)).body;
  expect(trail.visibility).toBe("public"); expect(trail.steps.every((step: { sharing: string }) => step.sharing === "public")).toBe(true);
  expect(await sharingOf(outside)).toBe("private"); expect(await sharingOf(foreign)).toBe("private");
});

it("shows visitors only public items, and no private fields", async () => {
  const { id, slug } = await create(); await setVisibility(id, "public").expect(200);
  // Added after publishing, along with an ID the owner does not own.
  await call("put", `/trails/${id}/steps`, { steps: steps(items[2]!, items[1]!, items[0]!) }).expect(200);
  await models.TrailModel.updateOne({ _id: id }, { $push: { steps: { contentId: foreign, note: "FOREIGN-NOTE" } } });
  const response = await visit(slug).expect(200), { trail } = response.body;
  expect(Object.keys(trail).sort()).toEqual(["description", "steps", "title", "username"]);
  expect(trail).toMatchObject({ title: "Bread", description: "All *about* bread", username: "owner" });
  expect(trail.steps.map((step: { item: { title: string }; note: string }) => [step.item.title, step.note])).toEqual([["Two", "Note 1"], ["One", "Note 2"]]);
  for (const step of trail.steps) { expect(Object.keys(step).sort()).toEqual(["item", "note"]); expect(publicContentDTOSchema.parse(step.item)).toEqual(step.item); }
  for (const value of ["HIDDEN", "FOREIGN", "SECRET", "Note 0", "intent", "why", "lastOpenedAt", "openCount", "inInbox", "archivedAt", "triagedAt", "userId", "password", items[2]!, id, String(owner.user._id)]) expect(response.text).not.toContain(value);
});
it("leaves out items that become private or are deleted later, and brings back public ones", async () => {
  const { id, slug } = await create(); await setVisibility(id, "public").expect(200);
  const titles = async () => (await visit(slug).expect(200)).body.trail.steps.map((step: { item: { title: string } }) => step.item.title);
  const share = (sharing: string) => call("put", `/content/${items[0]}/visibility`, { sharing }).expect(200);
  await share("private"); expect(await titles()).toEqual(["Two"]); expect((await read(id)).steps[0]).toMatchObject({ sharing: "private" });
  await share("public"); expect(await titles()).toEqual(["One", "Two"]);
  await call("delete", `/content/${items[1]}`).expect(200); expect(await titles()).toEqual(["One"]); expect(order(await read(id))).toEqual([items[0]]);
  await models.UserModel.updateOne({ _id: owner.user._id }, { deletedAt: new Date() }); await visit(slug).expect(404);
});
it("lists public trails on the board only while the board is shared", async () => {
  const shown = await create([items[0]!, items[1]!], "Shown"); await create([], "PRIVATE-TRAIL"); await setVisibility(shown.id, "public").expect(200);
  await call("put", `/trails/${shown.id}/steps`, { steps: steps(...items) }).expect(200);
  await models.LinkModel.create([{ userId: owner.user._id, hash: "board", share: true }, { userId: other.user._id, hash: "other", share: true }]);
  const board = await call("get", "/brain/board", undefined, null).expect(200);
  expect(board.body.trails).toEqual([{ title: "Shown", slug: shown.slug, stepCount: 2 }]); expect(board.text).not.toContain("PRIVATE-TRAIL");
  expect((await call("get", "/brain/other", undefined, null).expect(200)).body.trails).toEqual([]);
  await models.LinkModel.updateOne({ hash: "board" }, { share: false });
  expect((await call("get", "/brain/board", undefined, null).expect(403)).text).not.toContain(shown.slug);
  await visit(shown.slug).expect(200); // Its own link does not depend on the board.
});
it("limits requests per user, and public reads as well", async () => {
  await spendRateLimit(trailsLimiter, String(owner.user._id), 120);
  for (const [method, path, body] of [["get", "/trails"], ["post", "/trails", { title: "x" }], ["get", `/trails/${missing}`], ["patch", `/trails/${missing}`, { title: "x" }], ["delete", `/trails/${missing}`], ["put", `/trails/${missing}/steps`, { steps: [] }], ["put", `/trails/${missing}/visibility`, { visibility: "private" }]] as [Method, string, object?][]) {
    expect((await call(method, path, body).expect(429)).body.error.code).toBe("rate_limited");
  }
  await call("get", "/trails", undefined, other).expect(200);
  expect((await visit("nonsense").expect(404)).headers["ratelimit-policy"]).toContain("120");
});
