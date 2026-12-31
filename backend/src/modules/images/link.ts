import { createHash } from "node:crypto";
import { fileTypeFromBuffer } from "file-type";
import { FetchError, safeFetchLinkedImage, safeProbe } from "../../integrations/fetcher.js";
import { RetryLaterError } from "../../jobs/retryLater.js";
import { getLogger, requestError } from "../../logger.js";
import { decodeDataImage, IMAGE_MAX_BYTES, imageProblems, isDataImage, linkedImageType, looksLikeImageUrl, unwrapImageUrl, type ImageProblem } from "../../shared/imageLinks.js";
import { detectType } from "../../shared/urls.js";

/** An image that has passed every check and is ready to be copied. */
export interface ImageFile {
  bytes: Buffer; hash: string;
  /** Where it was found. Null for uploads and pasted image data. */
  sourceUrl: string | null;
  sourceKind: "pasted-image" | null;
}
export const imageFile = (bytes: Buffer, source: Partial<Pick<ImageFile, "sourceUrl" | "sourceKind">> = {}): ImageFile =>
  ({ sourceUrl: null, sourceKind: null, ...source, bytes, hash: createHash("sha256").update(bytes).digest("hex") });

const refuse = (problem: ImageProblem) => new FetchError(problem, "The address is not an image that can be copied.");
/** Refuses a Content-Type header that is not a supported image, and says what is wrong with it. */
function checkType(contentType: string) {
  if (!contentType.startsWith("image/")) throw refuse("not_image");
  if (contentType.startsWith("image/svg")) throw refuse("svg");
  if (!linkedImageType(contentType)) throw refuse("unsupported_image");
}
/** The file has to be a supported image itself. Which one may differ from its label: sites often send a WebP as image/jpeg. */
async function checkBytes(bytes: Uint8Array) {
  const detected = await fileTypeFromBuffer(bytes).catch(() => undefined);
  if (!detected || !linkedImageType(detected.mime)) throw refuse("mismatch");
}

/**
 * Downloads the image at an address. What the server answers decides, never the address itself: first the reported type and size,
 * then the size of what arrives, then the file's first bytes. `wait` is for requests a person is waiting for.
 */
export async function downloadImage(link: string, wait: boolean): Promise<ImageFile> {
  const sourceUrl = unwrapImageUrl(link);
  const { contentType, size } = await safeProbe(sourceUrl, wait);
  checkType(contentType);
  if (size !== null && size > IMAGE_MAX_BYTES) throw refuse("too_large");
  const file = await safeFetchLinkedImage(sourceUrl, wait);
  checkType(file.contentType);
  await checkBytes(file.body);
  return imageFile(file.body, { sourceUrl });
}

export interface ImageCheck { image: ImageFile | null; /** Why something that looked like an image is not one. */ problem: ImageProblem | null }
const nothing: ImageCheck = { image: null, problem: null };
// The server itself said that it is an image, whatever the address looks like.
const surelyImage = new Set<string>(["svg", "unsupported_image", "mismatch", "too_large"]);

/** Decides whether a link that is being saved is an image. Never throws: any failure means the link is saved as a link. */
export async function checkImageLink({ link, type }: { link?: string | undefined; type?: string | undefined }): Promise<ImageCheck> {
  // Another chosen type is respected, and the pages of the known providers are never images.
  if (!link || (type !== "image" && (type !== undefined || detectType(link) !== "article"))) return nothing;
  try { return { image: await downloadImage(link, true), problem: null }; }
  catch (error) {
    const code = error instanceof RetryLaterError ? "slow_down" : error instanceof FetchError ? error.code === "content_type" ? "not_image" : error.code : undefined;
    if (!code) getLogger().error({ err: requestError(error) }, "Image check failed");
    const problem = code && Object.hasOwn(imageProblems, code) ? code as ImageProblem : "fetch_failed";
    // Most links are ordinary pages. Nobody needs to hear that those are not images.
    return { image: null, problem: type === "image" || surelyImage.has(problem) || looksLikeImageUrl(link) ? problem : null };
  }
}

/** Reads an image pasted as a data: address. Null if the text is something else. */
export async function readDataImage(text: unknown): Promise<ImageCheck | null> {
  if (typeof text !== "string" || !isDataImage(text)) return null;
  const decoded = decodeDataImage(text);
  if ("problem" in decoded) return { image: null, problem: decoded.problem };
  try { await checkBytes(decoded.bytes); } catch { return { image: null, problem: "mismatch" }; }
  return { image: imageFile(Buffer.from(decoded.bytes.buffer), { sourceKind: "pasted-image" }), problem: null };
}
