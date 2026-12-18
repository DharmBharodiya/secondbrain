import { afterAll, beforeEach, vi } from "vitest";
import request from "supertest";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { fileURLToPath } from "node:url";

// Never load local secrets or call external providers from regression tests.
vi.mock("dotenv", () => ({ default: { config: vi.fn() } }));
vi.mock("../src/config/gemini.js", () => ({
  model: {
    generateContent: vi.fn(async () => ({
      response: { text: () => "Synthetic test response" },
    })),
  },
}));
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
const mongo = await MongoMemoryServer.create({
  binary: {
    downloadDir: fileURLToPath(
      new URL("../.cache/mongodb-binaries/", import.meta.url),
    ),
  },
  instance: { dbName: "archive_security_test" },
});

process.env.MONGODB_URI = mongo.getUri("archive_security_test");
process.env.JWT_SECRET_USER = testSecret;

const { connectDb, ...models } = await import("../src/db.js");
export { models };
const { buildApp } = await import("../src/app.js");
await connectDb();
await Promise.all(Object.values(models).map((model) => model.init()));

export const app = buildApp();
export const api = request(app);

beforeEach(async () => {
  await Promise.all(Object.values(models).map((model) => model.deleteMany({})));
  vi.clearAllMocks();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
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
