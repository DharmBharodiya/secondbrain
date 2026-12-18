import { getLogger } from "../src/logger.js";
import { afterEach, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { models } from "./helpers.js";
import { assetsMigration } from "../src/migrations/004-assets.js";
import { parseCloudinaryUrl } from "../src/utils/cloudinaryUrl.js";
afterEach(() => vi.restoreAllMocks());
it.each([
  ["https://res.cloudinary.com/test-cloud/image/upload/v123/archive/cat.jpg", "archive/cat"],
  ["https://res.cloudinary.com/test-cloud/image/upload/f_auto,q_auto,w_600/v123/archive/cat.png", "archive/cat"],
  ["https://res.cloudinary.com/test-cloud/image/upload/archive/cat.png", "archive/cat"],
  ["https://res.cloudinary.com/test-cloud/image/upload/v123/archive/space%20cat.webp", "archive/space cat"],
  ["https://res.cloudinary.com/other/image/upload/v123/archive/cat.jpg", null],
  ["https://res.cloudinary.com/test-cloud/image/fetch/https://example.com/cat.jpg", null],
  ["https://res.cloudinary.com/test-cloud/image/upload/w_600/archive/cat.jpg", null],
  ["https://res.cloudinary.com.evil.example/test-cloud/image/upload/v123/cat.jpg", null],
] as const)("parses safe Cloudinary public IDs conservatively (%s)", (url, expected) => {
  expect(parseCloudinaryUrl(url, "test-cloud")?.publicId ?? null).toBe(expected);
});
it("plans and reports unparseable URLs, backfills parseable assets only, and rolls back", async () => {
  const db = mongoose.connection.db!;
  const base = "https://res.cloudinary.com/test-cloud/image/";
  const old = await models.ContentModel.create({ title: "Old", imageUrl: base + "upload/v123/archive/cat.jpg" });
  const skipped = await models.ContentModel.create({ title: "Ambiguous", imageUrl: base + "fetch/unsafe.jpg?token=synthetic-private" });
  await models.ContentModel.create({ title: "New", imageUrl: base + "upload/v123/archive/new.jpg", imagePublicId: "archive/new", imageResourceType: "image" });
  await models.ContentModel.create({ title: "External", imageUrl: "https://example.com/cat.jpg" });
  const log = vi.spyOn(getLogger(), "warn").mockImplementation(() => {});
  expect(await assetsMigration.plan(db, "up")).toMatchObject({ candidates: 2, backfill: 1, unparseable: 1 });
  expect(await models.ContentModel.findById(old._id).lean()).not.toHaveProperty("imagePublicId");
  const output = JSON.stringify(log.mock.calls);
  expect(output).toContain("fetch/unsafe.jpg");
  expect(output).not.toContain("synthetic-private");
  await assetsMigration.up(db);
  expect(await models.ContentModel.findById(old._id)).toMatchObject({ imagePublicId: "archive/cat", imageResourceType: "image" });
  expect(await models.ContentModel.findById(skipped._id).lean()).not.toHaveProperty("imagePublicId");
  await assetsMigration.down(db);
  expect(await models.ContentModel.findById(old._id).lean()).not.toHaveProperty("imagePublicId");
  expect(await models.ContentModel.findOne({ title: "New" })).toMatchObject({ imagePublicId: "archive/new" });
});
