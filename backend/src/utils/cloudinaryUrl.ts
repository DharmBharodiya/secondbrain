// Versioned upload URLs identify the asset unambiguously. Avoid guessing at
// versionless transformation paths, custom domains, fetch URLs or another cloud.
export function parseCloudinaryUrl(value: string, cloudName: string) {
  try {
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || url.hostname !== "res.cloudinary.com" || url.username || url.password) return null;
    const parts = url.pathname.slice(1).split("/").map(part => decodeURIComponent(part));
    if (parts[0] !== cloudName || parts[1] !== "image" || parts[2] !== "upload") return null;
    const path = parts.slice(3);
    const version = path.findIndex(part => /^v\d+$/.test(part));
    if (version < 0 && path.some(part => /,|^[a-z]{1,3}_|^s--/.test(part))) return null;
    const publicId = path.slice(version < 0 ? 0 : version + 1).join("/").replace(/\.[a-z\d]+$/i, "");
    if (!publicId || publicId.split("/").some(part => !part || part === "." || part === "..")) return null;
    return { publicId, resourceType: "image" };
  } catch { return null; }
}
