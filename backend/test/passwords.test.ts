import { describe, expect, it, vi } from "vitest";
import bcrypt from "bcrypt";
import { api, createUser, models } from "./helpers.js";

// Normal tests use cost 4. This fixture needs a higher target to prove a real
// cost-4 hash is upgraded, while keeping the regression fast.
vi.hoisted(() => { process.env.BCRYPT_COST = "5"; });
const { env } = await import("../src/config/env.js");

describe("S05 configured password hashing", () => {
  it("hashPassword uses the configured work factor", async () => {
    const { hashPassword } = await import("../src/utils/passwords.js");
    expect(bcrypt.getRounds(await hashPassword("test-password"))).toBe(env.BCRYPT_COST);
  });

  it("signup stores the configured work factor", async () => {
    await api.post("/api/v1/signup").send({
      username: "new-user", password: "test-password", sharedQuote: "A quote",
    }).expect(201);
    const user = await models.UserModel.findOne({ username: "new-user" }).select("+password");
    expect(bcrypt.getRounds(user!.password)).toBe(env.BCRYPT_COST);
  });

  it("password change stores the configured work factor", async () => {
    const { user, password, token } = await createUser();
    await api.put("/api/v1/password").set("Authorization", token)
      .send({ oldPassword: password, newPassword: "changed-password" }).expect(200);
    const updated = await models.UserModel.findById(user._id).select("+password");
    expect(bcrypt.getRounds(updated!.password)).toBe(env.BCRYPT_COST);
    expect(await bcrypt.compare("changed-password", updated!.password)).toBe(true);
  });

  it("upgrades a seeded cost-4 hash after successful signin", async () => {
    const { user, password } = await createUser();
    expect(bcrypt.getRounds(user.password)).toBe(4);
    await api.post("/api/v1/signin").send({ username: user.username, password }).expect(200);
    const updated = await models.UserModel.findById(user._id).select("+password");
    expect(bcrypt.getRounds(updated!.password)).toBe(env.BCRYPT_COST);
    expect(await bcrypt.compare(password, updated!.password)).toBe(true);
  });

  it("does not downgrade an existing stronger hash", async () => {
    const { user, password } = await createUser();
    const strongerHash = await bcrypt.hash(password, 6);
    await models.UserModel.updateOne({ _id: user._id }, { password: strongerHash });
    await api.post("/api/v1/signin").send({ username: user.username, password }).expect(200);
    const updated = await models.UserModel.findById(user._id).select("+password");
    expect(updated!.password === strongerHash).toBe(true);
  });

  it("does not upgrade a hash when signin fails", async () => {
    const { user } = await createUser();
    await api.post("/api/v1/signin").send({ username: user.username, password: "wrong-password" }).expect(401);
    const updated = await models.UserModel.findById(user._id).select("+password");
    expect(bcrypt.getRounds(updated!.password)).toBe(4);
  });
});
