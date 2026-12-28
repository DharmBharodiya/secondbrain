import { describe, expect, it } from "vitest";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import { api, createUser, models } from "./helpers.js";

const { env } = await import("../src/config/env.js");
const userUrl = "/api/v1/user";

describe("S04 token lifecycle", () => {
  it("defaults tokenVersion to zero and signs HS256 sub/tv tokens with expiry", async () => {
    const { user, password } = await createUser();
    expect(user.tokenVersion).toBe(0);
    const response = await api.post("/api/v1/signin")
      .send({ username: user.username, password }).expect(200);
    const decoded = jwt.decode(response.body.token, { complete: true })!;
    expect(decoded.header.alg).toBe("HS256");
    expect(decoded.payload).toMatchObject({ sub: user._id.toString(), tv: 0 });
    const payload = decoded.payload as jwt.JwtPayload;
    expect(typeof payload.exp).toBe("number");
    expect(payload.exp! - payload.iat!).toBe(7 * 24 * 60 * 60);
  });

  it("rejects expired tokens", async () => {
    const { user } = await createUser();
    const token = jwt.sign({ sub: user._id.toString(), tv: 0 }, env.JWT_SECRET,
      { algorithm: "HS256", expiresIn: -1 });
    await api.get(userUrl).set("Authorization", token).expect(401);
  });

  it("rejects tampered tokens", async () => {
    const { token } = await createUser();
    const parts = token.split(".");
    parts[2] = (parts[2]![0] === "a" ? "b" : "a") + parts[2]!.slice(1);
    await api.get(userUrl).set("Authorization", parts.join(".")).expect(401);
  });

  it.each(["raw", "Bearer"])("accepts %s authorization", async (format) => {
    const { user, token } = await createUser();
    const response = await api.get(userUrl)
      .set("Authorization", format === "raw" ? token : `Bearer ${token}`).expect(200);
    expect(response.body.user._id).toBe(user._id.toString());
  });

  it("revokes old sessions on password change and returns a working fresh token", async () => {
    const { user, token, password } = await createUser();
    const response = await api.put("/api/v1/password").set("Authorization", token)
      .send({ oldPassword: password, newPassword: "changed-password" }).expect(200);
    expect(typeof response.body.token).toBe("string");
    expect((await models.UserModel.findById(user._id))?.tokenVersion).toBe(1);
    await api.get(userUrl).set("Authorization", token).expect(401);
    await api.get(userUrl).set("Authorization", `Bearer ${response.body.token}`).expect(200);
  });

  it("answers a wrong current password with 403, keeping the session and the password", async () => {
    const { user, token, password } = await createUser();
    const response = await api.put("/api/v1/password").set("Authorization", token)
      .send({ oldPassword: "wrong-password", newPassword: "changed-password" }).expect(403);
    expect(response.body.error.code).toBe("wrong_password");
    await api.get(userUrl).set("Authorization", token).expect(200);
    await api.post("/api/v1/signin").send({ username: user.username, password }).expect(200);
  });

  it("rejects deleted users' tokens", async () => {
    const { user, token } = await createUser();
    await models.UserModel.deleteOne({ _id: user._id });
    await api.get(userUrl).set("Authorization", token).expect(401);
  });

  it.each(["legacy", "missing-sub", "missing-tv", "wrong-version", "missing-exp", "wrong-algorithm"])(
    "rejects %s tokens", async (variant) => {
      const { user } = await createUser();
      const payload: jwt.JwtPayload = { sub: user._id.toString(), tv: 0 };
      if (variant === "legacy") { delete payload.sub; delete payload.tv; payload.id = user._id.toString(); }
      if (variant === "missing-sub") delete payload.sub;
      if (variant === "missing-tv") delete payload.tv;
      if (variant === "wrong-version") payload.tv = 1;
      const token = jwt.sign(payload, env.JWT_SECRET, {
        algorithm: variant === "wrong-algorithm" ? "HS384" : "HS256",
        ...(variant === "missing-exp" ? {} : { expiresIn: "7d" }),
      });
      await api.get(userUrl).set("Authorization", token).expect(401);
    },
  );

  it("lets existing users without a stored version sign in with version zero", async () => {
    await models.UserModel.collection.insertOne({
      username: "existing-user", password: await bcrypt.hash("test-password", 4),
      sharedQuote: "Existing quote",
    });
    const response = await api.post("/api/v1/signin")
      .send({ username: "existing-user", password: "test-password" }).expect(200);
    expect((jwt.decode(response.body.token) as jwt.JwtPayload).tv).toBe(0);
    await api.get(userUrl).set("Authorization", response.body.token).expect(200);
  });
});
