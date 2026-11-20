import { afterAll, beforeEach, vi } from "vitest";
import express from "express";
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

const originalUri = process.env.MONGODB_URI;
const originalSecret = process.env.JWT_SECRET_USER;
const testSecret = "isolated-security-test-secret-at-least-32-characters";
const mongo = await MongoMemoryServer.create({
  binary: {
    downloadDir: fileURLToPath(
      new URL("../node_modules/.cache/mongodb-binaries/", import.meta.url),
    ),
  },
  instance: { dbName: "archive_security_test" },
});

process.env.MONGODB_URI = mongo.getUri();
process.env.JWT_SECRET_USER = testSecret;

export const models = await import("../src/db.js");
const { router } = await import("../src/routes/routes.js");
await mongoose.connection.asPromise();
await Promise.all(Object.values(models).map((model) => model.init()));

export const app = express();
app.use(express.json());
app.use("/api/v1", router);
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
  const token = jwt.sign({ id: user._id.toString() }, testSecret);
  return { user, token, password };
}

export function createContent(
  userId: mongoose.Types.ObjectId,
  sharing: "public" | "private" = "private",
) {
  return models.ContentModel.create({ title: "Test content", userId, sharing });
}
