import cloudinary from "../config/cloudinary.js";

export async function deleteAsset(publicId: string, resourceType = "image") {
  try {
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
    if (result.result !== "ok" && result.result !== "not found") throw new Error("Asset deletion was not confirmed");
  } catch {
    // Do not log provider payloads, which may include credentials or signed URLs.
    console.error("Asset cleanup failed", { publicId, resourceType });
  }
}
