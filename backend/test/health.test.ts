import { afterEach, expect, it } from "vitest";
import mongoose from "mongoose";
import { api } from "./helpers.js";
const descriptor = Object.getOwnPropertyDescriptor(mongoose.connection, "readyState");
afterEach(() => {
  if (descriptor) Object.defineProperty(mongoose.connection, "readyState", descriptor);
  else Reflect.deleteProperty(mongoose.connection, "readyState");
});
function state(value: number) {
  Object.defineProperty(mongoose.connection, "readyState", { value, configurable: true });
}
it("reports process health without requiring a database connection", async () => {
  state(0);
  expect((await api.get("/healthz").expect(200)).body).toEqual({ status: "ok" });
});
it("reports ready only when Mongoose is connected", async () => {
  expect((await api.get("/readyz").expect(200)).body).toEqual({ status: "ready" });
  for (const disconnected of [0, 2, 3]) {
    state(disconnected);
    expect((await api.get("/readyz").expect(503)).body).toEqual({ status: "not_ready" });
  }
});
