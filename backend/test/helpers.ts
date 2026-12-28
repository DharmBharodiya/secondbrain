import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeEach, inject, vi } from "vitest";
import type { Request, RequestHandler, Response } from "express";
import request from "supertest";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import type {} from "./global-setup.js";

// Never load local secrets or call external providers from regression tests.
vi.mock("dotenv", () => ({ default: { config: vi.fn() } }));
vi.mock("../src/config/gemini.js", () => ({
  model: {
    generateContent: vi.fn(async () => ({
      response: { text: () => "Synthetic test response" },
    })),
  },
}));
// Ask fails unless a test supplies replies.
vi.mock("../src/config/askModel.js", async () => {
  const { TextModelError } = await import("../src/integrations/llm.js");
  return { askModel: { model: "test-model", generate: vi.fn(async () => { throw new TextModelError("provider_busy"); }) } };
});
// The provider is unavailable unless a test supplies vectors.
vi.mock("../src/config/embeddings.js", async () => {
  const { EmbeddingError } = await import("../src/integrations/llm.js");
  return { embeddings: { model: "test-embedding", dims: 3, embed: vi.fn(async () => { throw new EmbeddingError("missing_key"); }) } };
});
vi.mock("../src/utils/UploadFile.js", () => ({
  UploadFile: vi.fn(() => {
    throw new Error("External uploads are forbidden in tests");
  }),
}));
vi.mock("../src/config/cloudinary.js", () => ({ default: { uploader: { destroy: vi.fn(async () => {
  throw new Error("External asset deletion is forbidden in tests");
}) } } }));

const originalUri = process.env.MONGODB_URI;
const originalSecret = process.env.JWT_SECRET_USER;
const testSecret = "isolated-security-test-secret-at-least-32-characters";
// One in-memory server serves the whole run; each file gets its own database on it.
process.env.MONGODB_URI = `${inject("mongoUri")}archive_security_test_${randomUUID()}`;
process.env.JWT_SECRET_USER = testSecret;

const { connectDb, ...models } = await import("../src/db.js");
export { models };
const { buildApp } = await import("../src/app.js");
await connectDb();
await Promise.all(Object.values(models).map((model) => model.init()));

export const app = buildApp();
// Given a bare app, Supertest opens and closes a listener for every single request.
const server = createServer(app);
await new Promise<void>((done, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", done); });
export const api = request(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);

beforeEach(async () => {
  await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
  vi.clearAllMocks();
});

afterAll(async () => {
  await new Promise<void>(done => { server.close(() => done()); server.closeAllConnections(); });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (originalUri === undefined) delete process.env.MONGODB_URI;
  else process.env.MONGODB_URI = originalUri;
  if (originalSecret === undefined) delete process.env.JWT_SECRET_USER;
  else process.env.JWT_SECRET_USER = originalSecret;
});

export async function createUser(username = "owner") {
  const password = "test-password";
  const user = await models.UserModel.create({
    username,
    password: await bcrypt.hash(password, 4),
    sharedQuote: `${username}'s quote`,
  });
  const token = jwt.sign({ sub: user._id.toString(), tv: user.tokenVersion }, testSecret,
    { expiresIn: "7d", algorithm: "HS256" });
  return { user, token, password };
}

export function createContent(
  userId: mongoose.Types.ObjectId,
  sharing: "public" | "private" = "private",
) {
  return models.ContentModel.create({ title: "Test content", userId, sharing });
}

// Spends a user's allowance in process, against the same store the routes use.
// Sending hundreds of authenticated HTTP requests instead only measures the machine.
export async function spendRateLimit(limiter: RequestHandler, userId: string, times: number) {
  const next = vi.fn();
  const res = { headersSent: false, setHeader: vi.fn(), append: vi.fn(), on: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as unknown as Response;
  for (let spent = 0; spent < times; spent++) await limiter({ userId, headers: {}, ip: "127.0.0.1", app: { get: () => false } } as unknown as Request, res, next);
  if (next.mock.calls.length !== times) throw new Error("The limiter blocked requests before the expected limit");
}
