# Search by color

Items with an image can be found by its colors: with the color picker beside the Library's search bar, by clicking a color in an item's details, with `color:orange` or `color:#ff7a00` in the command palette, and with `color=` in the API. Everything is computed on the server with fixed rules. No AI is used, and nothing is sent to anyone.

## Extracting colors

The background job `extract-colors` ([job.ts](../backend/src/modules/colors/job.ts)) runs after an image is uploaded or [copied from its address](IMAGE_LINKS.md), and after enrichment finds a new thumbnail. Migration [018](MIGRATIONS.md) queues it for older items.

1. **Which image:** the one the app shows for the item, which is the owner's upload or else the thumbnail from enrichment. No other address is fetched. Uploads are read as the 600-pixel Cloudinary copy that the lists also use.
2. **Fetching:** through [the SSRF-safe fetcher](adr/006-ssrf-safe-fetching.md), with the same rules per host. `image/*` only, 5 MiB and five seconds at most.
3. **Decoding:** JPEG, PNG, WebP, GIF (first frame) and AVIF, recognized by content rather than by label, up to 40 million pixels. SVG is refused. The image is resized to 64 × 64 pixels without keeping its shape, since only the share of each color matters. Pixels that are more than half transparent are ignored.
4. **Grouping:** k-means with five groups in CIE Lab (D65), with k-means++ starting points from a fixed seed, so the same image always gives the same palette. Groups closer than CIEDE2000 **8** are merged, because they look like shades of one color. Groups with less than **2%** of the image are dropped, so weights can add up to a little less than 1.

Stored on the item: `palette` (up to five `{ hex, lab, weight }`, largest first), `colorBuckets`, `paletteSource` (`thumbnail` or `upload`) and `paletteStatus`:

| Status | Meaning |
| --- | --- |
| `none` | No image, or an older item that migration 018 has not reached |
| `pending` | Waiting for the job |
| `done` | Extracted. The palette is empty if the image is fully transparent |
| `failed` | The last attempt failed. Server and network errors are tried up to five times. A blocked address, too large a file or an image that cannot be decoded is not tried again |

"Refresh preview" tries a failed thumbnail again. When the thumbnail changes or its link is replaced, the old colors are removed at once. The owner's API responses and the data export include the palette; public boards and connected apps do not.

## The twelve names

Each palette color with at least **10%** of the image puts the item in one bucket ([buckets.ts](../backend/src/modules/colors/buckets.ts)). `L` is lightness, `C` chroma and `h` hue in degrees, all from Lab. The first rule that fits applies:

| Bucket | Rule |
| --- | --- |
| black | C < 3 × (20 − L): the darker a color, the more chroma it needs to look like one |
| white | L ≥ 90 and C < 15 |
| gray | C < 12 |
| pink | h from 340 to 15 with L ≥ 40; h from 15 to 44 with L ≥ 65 |
| red | the rest of h from 340 to 44, except muted colors (h from 15, C < 30), which are brown |
| brown | h from 44 to 80 when dark (L < 65 and C < 70) or muted (L < 82 and C < 35); h from 80 to 92 when L < 65, or muted |
| orange | the rest of h from 44 to 80 |
| yellow | the rest of h from 80 to 92; h from 92 to 112 with L ≥ 65 |
| green | h from 92 to 112 when darker (olive); h from 112 to 165 |
| teal | h from 165 to 220 |
| blue | h from 220 to 300; up to 308 with L < 45, because Lab puts pure blue at 306 |
| purple | the rest of h up to 340, except vivid magenta (h ≥ 320, L ≥ 55, C ≥ 80), which is pink |

These boundaries were set by hand on nearly 100 reference colors, mostly web colors. People disagree near the edges.

After a change to these rules, stored buckets are out of date until the colors are extracted again.

## Searching

`GET /content` and `GET /content/search` accept `color=<name>` or `color=<#rrggbb>` (also `#rgb`; `#` is `%23` in a URL) and combine it with their other filters. Anything else is a validation error. Only colors with at least 10% of the image count.

- **By name:** items in that bucket, found with the `{ userId, colorBuckets, createdAt }` index and ordered by the weight of their largest color in the bucket.
- **By hex:** items in every bucket that can hold a close enough color, then ordered by the best `weight × closeness` of their colors. Closeness falls evenly from 1 for the same color to 0 at a CIEDE2000 distance of **18**, and colors past that do not match.
- **With words** (`/content/search`): the color decides which items may match, and the words decide their order.

Equal scores put the newest item first. `view=recent` ignores the color, as it does the other filters.

**Why 18:** it keeps `#ffa500` (14.4 away) as a match for `#ff7a00`, and navy (16.5) for pure blue, but leaves out red (19.3) and amber (23.8). It was chosen by looking at such pairs, not measured with users.

## Evaluation

`npm run eval:colors` in `backend/` makes images with known colors and checks what the job finds. CI runs it with `--check`. The limits, as CIEDE2000 distance and share of the image:

| Kind | Color | Weight |
| --- | ---: | ---: |
| Solid | 1 | 0.01 |
| Areas of two or three colors | 2 | 0.03 |
| Photo-like: uneven light, blotches, noise in every pixel, JPEG | 6 | 0.06 |
| Gradient | 6 | - |

"Main color" is the distance of the first palette color from the largest area. "Colors" is the distance for the worst area; for gradients, the average distance of a pixel to the nearest palette color. "Weights" is the worst error in an area's share, adding up the shades closest to it.

<!-- results: written by npm run eval:colors -->
| Kind | Image | Main color | Colors | Weights | Palette |
| --- | --- | ---: | ---: | ---: | --- |
| solid | red | 0.0 | 0.0 | 0.00 | #dc2626 100% |
| solid | orange | 0.0 | 0.0 | 0.00 | #ff7a00 100% |
| solid | yellow | 0.0 | 0.0 | 0.00 | #facc15 100% |
| solid | green | 0.0 | 0.0 | 0.00 | #17a34a 100% |
| solid | teal | 0.0 | 0.0 | 0.00 | #14b8a6 100% |
| solid | blue | 0.1 | 0.1 | 0.00 | #2563ea 100% |
| solid | purple | 0.0 | 0.0 | 0.00 | #9333ea 100% |
| solid | pink | 0.2 | 0.2 | 0.00 | #eb4899 100% |
| solid | brown | 0.0 | 0.0 | 0.00 | #8b4513 100% |
| solid | black | 0.0 | 0.0 | 0.00 | #000000 100% |
| solid | white | 0.0 | 0.0 | 0.00 | #ffffff 100% |
| solid | gray | 0.0 | 0.0 | 0.00 | #808080 100% |
| split | orange 70, navy 30 | 0.0 | 0.1 | 0.01 | #ff7a00 69%, #1f3a8a 30% |
| split | white 85, red 15 | 0.0 | 0.0 | 0.01 | #ffffff 84%, #dc2626 14% |
| split | black 88, yellow 12 | 0.0 | 0.0 | 0.01 | #0a0a0a 88%, #facc16 11% |
| split | teal 60, pink 40 | 0.4 | 0.4 | 0.01 | #0e766d 59%, #f9a8d3 39% |
| split | two greens, 65 and 35 | 0.0 | 0.0 | 0.01 | #14532d 64%, #86efac 34% |
| split | gray 55, blue 45 | 0.0 | 0.3 | 0.00 | #9ca3af 55%, #2764ea 45% |
| split | white 50, brown 30, green 20 | 0.5 | 0.6 | 0.00 | #f8f9fb 50%, #7d4b22 30%, #19a149 20% |
| gradient | orange to pink | 0.2 | 2.6 | - | #fc721c 33%, #ef4f83 28%, #f76443 22%, #f35a60 17% |
| gradient | black to white | 0.0 | 3.9 | - | #1e1e1e 23%, #575757 22%, #8d8d8d 20%, #bfbfbf 19%, #eaeaea 16% |
| gradient | blue to teal | 0.1 | 2.9 | - | #205ed5 23%, #237ccf 22%, #2698ca 20%, #29b1c5 17%, #2cc8c1 17% |
| gradient | yellow to purple | 0.3 | 4.3 | - | #e8b432 28%, #ca8a5c 20%, #b26980 19%, #9c4ba1 17%, #882fbf 16% |
| photo | beach | 0.4 | 3.8 | 0.00 | #7bb8e6 50%, #d9b98a 30%, #2d7993 14%, #145f7b 6% |
| photo | forest | 0.0 | 0.8 | 0.01 | #2f5d34 59%, #5a3b22 25%, #cee1eb 14% |
| photo | sunset | 0.4 | 1.3 | 0.01 | #e6743b 55%, #2b1d2e 44% |
| photo | plate on wood | 3.9 | 3.9 | 0.01 | #7f4f29 31%, #986742 30%, #eeece5 25%, #b2261e 11%, #ccbfb2 4% |
| photo | night street | 1.6 | 1.6 | 0.00 | #171920 75%, #d8992c 25% |
| photo | fog, very noisy | 1.4 | 2.9 | 0.03 | #a4acb1 31%, #55625a 21%, #c4ccd0 21%, #838c8e 17%, #303d35 10% |
<!-- end of results -->

The images are generated, not real photographs, and the merge distance was not tuned on separate images. The results show that extraction works as designed, not that people would name the same colors.

## Limits

- Small but striking details are lost: under 2% of the image is dropped, and under 10% cannot be searched. An item's details show such a color smaller, marked "Too small to search", and it cannot be clicked.
- A large background, such as a white page, usually comes first.
- Large gradients and busy photos can use up all five groups on shades.
- Neon and wide-gamut colors are reduced to sRGB.
- One request ranks the owner's newest 5,000 matching items.
- New colors appear when a list is next loaded, not while it is open.
- Sites that block automated requests give no colors, and Instagram links have no thumbnail to read.
