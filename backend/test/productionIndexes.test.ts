import { expect, it, vi } from "vitest";
import mongoose from "mongoose";
vi.mock("../src/config/env.js", () => ({ env: { NODE_ENV: "production" } }));
it("disables automatic index creation on production connections", async () => {
  const connect = vi.spyOn(mongoose, "connect").mockResolvedValueOnce(mongoose);
  const { connectDb } = await import("../src/db.js");
  await connectDb("mongodb://127.0.0.1/archive_security_test");
  expect(connect).toHaveBeenCalledWith("mongodb://127.0.0.1/archive_security_test", { autoIndex: false });
  connect.mockRestore();
});
