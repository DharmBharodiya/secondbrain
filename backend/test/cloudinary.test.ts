import { expect, it, vi } from "vitest";
import cloudinary from "../src/config/cloudinary.js";
import { UploadFile } from "../src/utils/UploadFile.js";
vi.mock("../src/config/cloudinary.js", () => ({ default: { uploader: {
  upload_stream: vi.fn((_options, callback) => ({ end: () => callback(null, { secure_url: "https://images.example/image.png" }) })),
} } }));
it("uploads into the default archive folder", async () => {
  await UploadFile(Buffer.from("synthetic-image"));
  expect(cloudinary.uploader.upload_stream).toHaveBeenCalledWith(
    { resource_type: "auto", folder: "archive" }, expect.any(Function),
  );
});
