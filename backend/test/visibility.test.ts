import { beforeEach, expect, it } from "vitest";
import { api, createUser, models } from "./helpers.js";

type Session = Awaited<ReturnType<typeof createUser>>;
let owner: Session, id: string;
beforeEach(async () => {
  owner = await createUser(); await models.LinkModel.create({ userId: owner.user._id, hash: "board", share: true });
  id = String((await models.ContentModel.create({ title: "Item", type: "note", userId: owner.user._id, sharing: "private" }))._id);
});
const put = (sharing: unknown, token = owner.token, contentId = id) => api.put(`/api/v1/content/${contentId}/visibility`).set("Authorization", token).send({ sharing });
const stored = async () => (await models.ContentModel.findById(id).lean())!;
const board = async () => (await api.get("/api/v1/brain/board").expect(200)).body.content.length;

it("sets the exact value, and the public board follows", async () => {
  expect((await put("public").expect(200)).body).toEqual({ sharing: "public" }); expect((await stored()).sharing).toBe("public"); expect(await board()).toBe(1);
  expect((await put("private").expect(200)).body).toEqual({ sharing: "private" }); expect((await stored()).sharing).toBe("private"); expect(await board()).toBe(0);
});
it("changes nothing when repeated, so two tabs asking for the same thing agree", async () => {
  await put("public").expect(200); const before = await stored();
  for (const response of await Promise.all([put("public"), put("public")])) expect([response.status, response.body]).toEqual([200, { sharing: "public" }]);
  expect(await stored()).toEqual(before);
  await Promise.all([put("private"), put("private")]); expect((await stored()).sharing).toBe("private");
});
it("sets items saved before visibility existed", async () => {
  await models.ContentModel.updateOne({ _id: id }, { $unset: { sharing: 1 } });
  await put("private").expect(200); expect((await stored()).sharing).toBe("private");
});
it("accepts only the two values", async () => {
  for (const value of ["Public", "", null, true, undefined, { $ne: "private" }]) await put(value).expect(400);
  await api.put(`/api/v1/content/${id}/visibility`).set("Authorization", owner.token).send({ sharing: "public", title: "x" }).expect(400);
  expect((await stored()).sharing).toBe("private");
});
it("is for the owner only", async () => {
  const other = await createUser("other");
  await put("public", other.token).expect(404); await put("public", "").expect(401);
  await put("public", owner.token, "0123456789abcdef01234567").expect(404); await put("public", owner.token, "nonsense").expect(400);
  expect((await stored()).sharing).toBe("private");
});
it("keeps the old switching endpoint working", async () => {
  for (const message of ["public", "private"]) expect((await api.post("/api/v1/brain/make-public").set("Authorization", owner.token).send({ contentId: id }).expect(200)).body).toEqual({ message });
});
