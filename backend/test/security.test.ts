import { describe, expect, it } from "vitest";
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
        sharedQuote: user.sharedQuote,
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
    }).expect(401);
    await api.post("/api/v1/signin").send({ username: user.username, password }).expect(200);
  });
});
