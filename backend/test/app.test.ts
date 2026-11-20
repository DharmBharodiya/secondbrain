import { describe, expect, it } from "vitest";
import { api } from "./helpers.js";

describe("O02 app boundary", () => {
  it("exports buildApp without opening a listener", async () => {
    const { buildApp } = await import("../src/app.js");
    expect(typeof buildApp).toBe("function");
  });
  it("returns JSON for unknown routes", async () => {
    const response = await api.get("/api/v1/does-not-exist").expect(404);
    expect(response.body.error.code).toBe("not_found");
  });
  it("limits JSON request bodies to 100kb", async () => {
    const response = await api.post("/api/v1/signin")
      .send({ username: "x".repeat(110 * 1024) }).expect(413);
    expect(response.body.error.code).toBe("payload_too_large");
  });
  it("allows the configured browser origin", async () => {
    const response = await api.get("/api/v1/does-not-exist")
      .set("Origin", "http://localhost:5173");
    expect(response.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
  });
  it("does not allow an unconfigured browser origin", async () => {
    const response = await api.get("/api/v1/does-not-exist")
      .set("Origin", "https://unconfigured.example");
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
