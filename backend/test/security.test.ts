import { describe, expect, it } from "vitest";
import mongoose from "mongoose";
import { api, createContent, createUser, models } from "./helpers.js";

function passwordKeys(value: unknown, path = "$"): string[] {
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => [
    ...(key === "password" ? [`${path}.${key}`] : []),
    ...passwordKeys(child, `${path}.${key}`),
  ]);
}

describe("S01 user serialization", () => {
  it("omits password from default user queries", async () => {
    const { user } = await createUser();
    const fetched = await models.UserModel.findById(user._id).lean();
    expect(passwordKeys(fetched)).toEqual([]);
  });

  it("public board JSON has no password keys and keeps the shareQuote DTO", async () => {
    const { user } = await createUser();
    await models.LinkModel.create({ userId: user._id, hash: "enabled", share: true });
    const content = await createContent(user._id, "public");
    await createContent(user._id, "private");

    const response = await api.get("/api/v1/brain/enabled").expect(200);
    expect(passwordKeys(response.body)).toEqual([]);
    expect(response.body.shareQuote).toEqual({
      username: user.username,
      sharedQuote: user.sharedQuote,
    });
    expect(response.body.content.map((item: { _id: string }) => item._id))
      .toEqual([content._id.toString()]);
  });

  it("GET /user JSON has no password keys and only the allowed user fields", async () => {
    const { user, token } = await createUser();
    const response = await api.get("/api/v1/user").set("Authorization", token).expect(200);
    expect(passwordKeys(response.body)).toEqual([]);
    expect(response.body).toEqual({
      user: {
        _id: user._id.toString(),
        username: user.username,
        sharedQuote: user.sharedQuote, aiFeaturesEnabled: true, revisitEnabled: true, revisitPerDay: 5, timeZone: null,
      },
    });
  });

  it("signup and signin still work when passwords are excluded by default", async () => {
    await api.post("/api/v1/signup").send({
      username: "new-user", password: "test-password", sharedQuote: "A quote",
    }).expect(201);
    const response = await api.post("/api/v1/signin").send({
      username: "new-user", password: "test-password",
    }).expect(200);
    expect(response.body.token).toEqual(expect.any(String));
    await api.get("/api/v1/user").set("Authorization", response.body.token).expect(200);
  });

  it("signin rejects the wrong password", async () => {
    await createUser();
    await api.post("/api/v1/signin").send({
      username: "owner", password: "wrong-password",
    }).expect(401);
  });

  it("password change works, accepts the new password and rejects the old one", async () => {
    const { user, token, password } = await createUser();
    const response = await api.put("/api/v1/password").set("Authorization", token).send({
      oldPassword: password, newPassword: "changed-password",
    }).expect(200);
    expect(response.body.message).toBe("Password updated.");
    await api.post("/api/v1/signin").send({
      username: user.username, password: "changed-password",
    }).expect(200);
    await api.post("/api/v1/signin").send({
      username: user.username, password,
    }).expect(401);
  });

  it("password change rejects an incorrect old password without changing it", async () => {
    const { user, token, password } = await createUser();
    await api.put("/api/v1/password").set("Authorization", token).send({
      oldPassword: "wrong-password", newPassword: "changed-password",
    }).expect(403);
    await api.post("/api/v1/signin").send({ username: user.username, password }).expect(200);
  });
});

describe("S02 owner-only stars", () => {
  it.each(["private", "public"] as const)(
    "rejects starring another user's %s item without storing a star",
    async (sharing) => {
      const owner = await createUser("owner");
      const caller = await createUser("caller");
      const content = await createContent(owner.user._id, sharing);
      await api.post(`/api/v1/star/${content._id}`)
        .set("Authorization", caller.token).expect(404);
      expect(await models.StarModel.countDocuments()).toBe(0);
    },
  );

  it("returns 400 for an invalid ObjectId without storing a star", async () => {
    const { token } = await createUser();
    await api.post("/api/v1/star/not-an-object-id").set("Authorization", token).expect(400);
    expect(await models.StarModel.countDocuments()).toBe(0);
  });

  it("returns 404 for a nonexistent content ID without storing a star", async () => {
    const { token } = await createUser();
    await api.post(`/api/v1/star/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", token).expect(404);
    expect(await models.StarModel.countDocuments()).toBe(0);
  });

  it("does not return directly inserted foreign or dangling stars", async () => {
    const owner = await createUser("owner");
    const caller = await createUser("caller");
    const own = await createContent(caller.user._id);
    const foreignPrivate = await createContent(owner.user._id, "private");
    const foreignPublic = await createContent(owner.user._id, "public");
    await models.StarModel.insertMany([
      { userId: caller.user._id, contentId: own._id },
      { userId: caller.user._id, contentId: foreignPrivate._id },
      { userId: caller.user._id, contentId: foreignPublic._id },
      { userId: caller.user._id, contentId: new mongoose.Types.ObjectId() },
      { userId: owner.user._id, contentId: foreignPrivate._id },
    ]);
    const response = await api.get("/api/v1/star").set("Authorization", caller.token).expect(200);
    expect(response.body.starredPosts.map((star: { contentId: { _id: string } | null }) =>
      star.contentId?._id)).toEqual([own._id.toString()]);
  });

  it.each(["private", "public"] as const)(
    "still stars and unstars the caller's own %s item",
    async (sharing) => {
      const { user, token } = await createUser();
      const content = await createContent(user._id, sharing);
      const starred = await api.post(`/api/v1/star/${content._id}`)
        .set("Authorization", token).expect(200);
      expect(starred.body.message).toBe("Starred.");
      expect(await models.StarModel.countDocuments({ userId: user._id })).toBe(1);
      const response = await api.get("/api/v1/star").set("Authorization", token).expect(200);
      expect(response.body.starredPosts[0].contentId._id).toBe(content._id.toString());
      const unstarred = await api.post(`/api/v1/star/${content._id}`)
        .set("Authorization", token).expect(200);
      expect(unstarred.body.message).toBe("Removed from starred");
      expect(await models.StarModel.countDocuments()).toBe(0);
    },
  );

  it("still requires login to read or change stars", async () => {
    await api.get("/api/v1/star").expect(401);
    await api.post(`/api/v1/star/${new mongoose.Types.ObjectId()}`).expect(401);
  });
});

describe("S08 board comments", () => {
  it("allows logged-out reads on an enabled board in createdAt ascending order", async () => {
    const { user } = await createUser();
    await models.LinkModel.create({ userId: user._id, hash: "enabled", share: true });
    await models.CommentModel.insertMany([
      { shareId: "enabled", userId: user._id, comment: "Later", createdAt: new Date("2026-01-02") },
      { shareId: "other-board", userId: user._id, comment: "Other", createdAt: new Date("2025-01-01") },
      { shareId: "enabled", userId: user._id, comment: "Earlier", createdAt: new Date("2026-01-01") },
    ]);
    const response = await api.get("/api/v1/comments/enabled").expect(200);
    expect(response.body.comments.map((comment: { comment: string }) => comment.comment))
      .toEqual(["Earlier", "Later"]);
  });

  it.each([
    ["missing", "get"], ["disabled", "get"],
    ["missing", "post"], ["disabled", "post"],
  ] as const)("returns 404 for a %s board on %s", async (board, method) => {
    const { user, token } = await createUser();
    if (board === "disabled") {
      await models.LinkModel.create({ userId: user._id, hash: board, share: false });
    }
    await models.CommentModel.create({ shareId: board, userId: user._id, comment: "Hidden comment" });
    if (method === "get") {
      await api.get(`/api/v1/comments/${board}`).expect(404);
    } else {
      await api.post(`/api/v1/comments/${board}`).set("Authorization", token)
        .send({ comment: "Should not be stored" }).expect(404);
      expect(await models.CommentModel.countDocuments({ shareId: board })).toBe(1);
    }
  });

  it("still requires login to post on an enabled board", async () => {
    const { user } = await createUser();
    await models.LinkModel.create({ userId: user._id, hash: "enabled", share: true });
    await api.post("/api/v1/comments/enabled").send({ comment: "A comment" }).expect(401);
    expect(await models.CommentModel.countDocuments()).toBe(0);
  });

  it.each([
    ["empty", ""], ["whitespace", "   "], ["1001 characters", "x".repeat(1001)],
    ["null", null], ["number", 42], ["missing", undefined],
  ])("returns 400 for a %s comment without storing it", async (_label, comment) => {
    const { user, token } = await createUser();
    await models.LinkModel.create({ userId: user._id, hash: "enabled", share: true });
    await api.post("/api/v1/comments/enabled").set("Authorization", token)
      .send({ comment }).expect(400);
    expect(await models.CommentModel.countDocuments()).toBe(0);
  });

  it.each([
    ["one character", "x", "x"],
    ["1000 characters", "x".repeat(1000), "x".repeat(1000)],
    ["trimmed text", "  A comment  ", "A comment"],
  ])("stores a valid %s comment", async (_label, comment, expected) => {
    const { user, token } = await createUser();
    await models.LinkModel.create({ userId: user._id, hash: "enabled", share: true });
    await api.post("/api/v1/comments/enabled").set("Authorization", token)
      .send({ comment }).expect(200);
    const stored = await models.CommentModel.findOne({ shareId: "enabled" });
    expect(stored?.comment).toBe(expected);
    expect(stored?.userId?.toString()).toBe(user._id.toString());
  });
});

describe("S07/S14 removed demo routes", () => {
  it.each([["get", "/chat", false], ["get", "/chat", true], ["post", "/chat-ai", false], ["post", "/chat-ai", true]] as const)("%s %s returns 404 (logged in: %s) without calling Gemini", async (method, path, loggedIn) => {
    const { askModel } = await import("../src/config/askModel.js");
    const pending = api[method]("/api/v1" + path);
    if (loggedIn) pending.set("Authorization", (await createUser()).token);
    await pending.expect(404);
    expect(askModel!.generate).not.toHaveBeenCalled();
  });

  it.each([false, true])("PUT /seed returns 404 (logged in: %s) without changing content", async (loggedIn) => {
    const { user, token } = await createUser();
    const content = await createContent(user._id, "private");
    const pending = api.put("/api/v1/seed");
    if (loggedIn) pending.set("Authorization", token);
    await pending.expect(404);
    expect((await models.ContentModel.findById(content._id))?.sharing).toBe("private");
  });
});
