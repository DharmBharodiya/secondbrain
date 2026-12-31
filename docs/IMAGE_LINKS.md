# Image links

Pasting the address of an image saves the image itself, shown like an upload, instead of a link. This covers addresses of image files, Google Images links, and image data ("Copy image address" in Google Images often gives this).

## What counts as an image

The rules are the same in the capture form, `POST /content`, the MCP tool `save_link` and migration 019 ([imageLinks.ts](../backend/src/shared/imageLinks.ts), [link.ts](../backend/src/modules/images/link.ts)).

1. **Unwrapping.** `google.com/imgres?imgurl=...` and `google.com/url?url=...` (or `q=`) are replaced by the address inside them before anything is requested. Other Google country domains work too.
2. **Asking the server.** The extension does not decide. A `HEAD` request reads the Content-Type. If `HEAD` is refused or gives no type, a `GET` for the first 4 KB is used. Only `image/jpeg`, `image/png`, `image/webp`, `image/gif` and `image/avif` continue.
3. **Checking the file.** The image is downloaded, and its first bytes must be those of one of the five types. It may be a different one than the server said, since many sites send a WebP labelled as a JPEG. The label is then ignored: the file is uploaded unchanged and without it, and Cloudinary works out the type from the content. A web page, an SVG or anything unknown is refused, whatever its label.
4. **Limits.** At most 10 MB, checked against the declared size first and while downloading. SVG is always refused, because it can contain scripts.

Requests go through [the SSRF-safe fetcher](adr/006-ssrf-safe-fetching.md): public addresses only, checked again for every redirect, five seconds per request, and the same rules per host as enrichment. If another request to the same host is under way, the check waits for it.

Links to known sites (YouTube, X, Instagram, Pinterest, Spotify) and links with another type chosen by hand are not checked.

**Image data** (`data:image/...;base64,...`) follows the same type and size rules. Its size is worked out from its length before it is decoded, and nothing is requested. In the browser it becomes a file and is uploaded like one, up to 10 MB. Clients that send it as text to `POST /content` are limited by the size of a request body (100 KB as JSON, 1 MB as a form field).

## What is stored

The image is copied to Cloudinary like an upload, so it still works if the original disappears. It is deleted with the item, and with the account.

| Field | Meaning |
| --- | --- |
| `type`, `link` | `image`, and no link |
| `imageUrl`, `imagePublicId`, `imageResourceType` | The copy, as for uploads |
| `sourceUrl` | The original address, after unwrapping. `null` for image data and uploads |
| `sourceKind` | `pasted-image` for image data, otherwise `null` |
| `imageWidth`, `imageHeight` | In pixels |
| `imageHash` | SHA-256 of the file, to notice duplicates. Never returned by the API |

`extract-colors` then works out the [colors](COLOR_SEARCH.md) from the copy. The owner's API responses and the data export include `sourceUrl`, `sourceKind`, `imageWidth` and `imageHeight`. Public boards and trails show the image without its source.

**Duplicates** are reported when the address is the same (ignoring tracking parameters) or the file is identical. As with links, the user can still save it again. Images saved before this feature have no hash, so they are not recognized by content.

## When it cannot be copied

The address is saved as an ordinary link with the usual preview, and the user is told why: "Saved as a link, because the image is larger than 10 MB." `POST /content` returns this as `message`, with the second half as `reason`. If the address did not look like an image and was not served as one, it is simply a link and nothing is said. Image data that cannot be used is refused with an explanation, since there is no address to save.

## In the form

`POST /content/check-image` with `{ link, type?: "image" }` returns `{ isImage, url, reason, matches }` and stores nothing. The form calls it 400 ms after the last change and shows "Image" with a preview, or the reason. It is limited to 60 checks per user per 15 minutes. If it fails, saving still works: `POST /content` always checks again. An image is therefore downloaded once for the check and once for the save.

The preview is loaded by the browser from the original site, without a referrer. Some sites refuse this; the image can still be saved.

## Existing links

[Migration 019](MIGRATIONS.md) reports saved links that look like images, and queues a `convert-image-link` job for each ([job.ts](../backend/src/modules/images/job.ts)). A link is converted only if it passes every check above. The title, notes, tags, sharing and dates stay. Anything else is left exactly as it was. Server and network errors are tried up to five times.
