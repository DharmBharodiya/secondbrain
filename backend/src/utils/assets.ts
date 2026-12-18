import cloudinary from "../config/cloudinary.js";
import { getLogger } from "../logger.js";

export async function deleteAsset(publicId: string, resourceType = "image", requestId?: string) {
  try {
    const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
    if (result.result !== "ok" && result.result !== "not found") throw new Error("Asset deletion was not confirmed");
  } catch {
    // Do not log provider payloads, which may include credentials or signed URLs.
    getLogger().error({ event: "asset_cleanup_failed", publicId, resourceType, requestId }, "Asset cleanup failed");
  }
}
