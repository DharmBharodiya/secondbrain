import { expect, it } from "vitest";
import mongoose from "mongoose";
import { createUser, models } from "./helpers.js";
import { indexesMigration } from "../src/migrations/003-indexes.js";

it("Library and public board winning plans use IXSCAN without hints", async () => {
  const { user } = await createUser();
  const other = await createUser("other");
  await models.ContentModel.insertMany(Array.from({ length: 400 }, (_, i) => ({
    title: `Item ${i}`, userId: i < 100 ? user._id : other.user._id,
    sharing: i % 2 ? "public" : "private", createdAt: new Date(2020, 0, 1 + i),
  })));
  expect(await indexesMigration.plan(mongoose.connection.db!, "up")).toEqual({ indexesToCreate: 3 });
  await indexesMigration.up(mongoose.connection.db!);
  expect(await indexesMigration.plan(mongoose.connection.db!, "up")).toEqual({ indexesToCreate: 0 });
  const library = await models.ContentModel.find({ userId: user._id }).sort({ createdAt: -1, _id: -1 }).limit(50).explain("executionStats");
  const board = await models.ContentModel.find({ userId: user._id, sharing: "public" }).sort({ createdAt: -1 }).explain("executionStats");
  expect(JSON.stringify(library.queryPlanner.winningPlan)).toContain("IXSCAN");
  expect(JSON.stringify(board.queryPlanner.winningPlan)).toContain("IXSCAN");
  expect((await models.CommentModel.collection.indexes()).some(index => index.name === "comments_board_created")).toBe(true);
  expect((await models.UserModel.collection.indexes()).some(index => index.name === "username_1" && index.unique)).toBe(true);
  await indexesMigration.down(mongoose.connection.db!);
  expect((await models.ContentModel.collection.indexes()).some(index => index.name === "content_owner_created_id")).toBe(false);
});
