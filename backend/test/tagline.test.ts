import { beforeEach, expect, it } from "vitest";
import { api, createUser, models } from "./helpers.js";
const { signupLimiter } = await import("../src/middlewares/rateLimits.js");
beforeEach(() => { signupLimiter.resetKey("::ffff:127.0.0.1"); signupLimiter.resetKey("127.0.0.1"); });
const message = "Your tagline can't be the same as your password.";

it("rejects a signup tagline matching the password without creating a user", async () => {
  const response = await api.post("/api/v1/signup").send({ username: "new-owner", password: "synthetic-password", sharedQuote: "  synthetic-password  " }).expect(400);
  expect(response.body).toEqual({ error: { code: "tagline_matches_password", message }, message });
  expect(await models.UserModel.countDocuments()).toBe(0);
});
it.each([undefined, "", "   ", "  Photography  ", "x".repeat(120)])("accepts optional/trimmed signup tagline (%s)", async sharedQuote => {
  await api.post("/api/v1/signup").send({ username: "new-owner", password: "synthetic-password", sharedQuote }).expect(201);
  expect((await models.UserModel.findOne({ username: "new-owner" }))?.sharedQuote).toBe(sharedQuote?.trim() ?? "");
});
it("rejects signup taglines over 120 characters without echoing submitted values", async () => {
  const quote = "private-marker-".repeat(10);
  const response = await api.post("/api/v1/signup").send({ username: "new-owner", password: "synthetic-password", sharedQuote: quote }).expect(400);
  expect(await models.UserModel.countDocuments()).toBe(0);
  expect(JSON.stringify(response.body)).not.toContain(quote);
  expect(JSON.stringify(response.body)).not.toContain("synthetic-password");
});
it("checks a tagline update against the stored password hash without modifying the profile", async () => {
  const { user, token, password } = await createUser();
  const response = await api.put("/api/v1/user/quote").set("Authorization", token).send({ sharedQuote: `  ${password}  ` }).expect(400);
  expect(response.body).toEqual({ error: { code: "tagline_matches_password", message }, message });
  expect((await models.UserModel.findById(user._id))?.sharedQuote).toBe(user.sharedQuote);
});
it.each(["", "   ", "  Photography  ", "x".repeat(120)])("allows empty or trimmed tagline updates (%s)", async sharedQuote => {
  const { user, token } = await createUser();
  await api.put("/api/v1/user/quote").set("Authorization", token).send({ sharedQuote }).expect(200);
  expect((await models.UserModel.findById(user._id))?.sharedQuote).toBe(sharedQuote.trim());
});
it.each(["x".repeat(121), null, 42, undefined])("rejects invalid tagline updates (%s)", async sharedQuote => {
  const { user, token } = await createUser();
  await api.put("/api/v1/user/quote").set("Authorization", token).send({ sharedQuote }).expect(400);
  expect((await models.UserModel.findById(user._id))?.sharedQuote).toBe(user.sharedQuote);
});
