import { expect, it, vi } from "vitest";
import { api, createUser } from "./helpers.js";
import { UploadFile } from "../src/utils/UploadFile.js";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");

it.each(["oversize", "executable", "non-image", "youtube"])("rejects %s before upload", async (variant) => {
  const { token } = await createUser();
  const bytes = variant === "oversize" ? Buffer.alloc(10 * 1024 * 1024 + 1)
    : variant === "executable" ? Buffer.from("MZ fake executable") : png;
  await api.post("/api/v1/content").set("Authorization", token)
    .field("title", "Image").field("type", variant === "youtube" ? "youtube" : "image")
    .attach("file", bytes, { filename: "image.png", contentType: variant === "non-image" ? "application/pdf" : "image/png" })
    .expect(variant === "oversize" ? 413 : 400);
  expect(UploadFile).not.toHaveBeenCalled();
});

it("accepts a valid image", async () => {
  const { token } = await createUser();
  vi.mocked(UploadFile).mockResolvedValueOnce({ secure_url: "https://images.example/image.png" });
  await api.post("/api/v1/content").set("Authorization", token)
    .field("title", "Image").field("type", "image")
    .attach("file", png, { filename: "image.png", contentType: "image/png" }).expect(201);
  expect(UploadFile).toHaveBeenCalledOnce();
});
