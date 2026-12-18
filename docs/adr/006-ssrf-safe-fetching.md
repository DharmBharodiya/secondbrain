# 006: SSRF-safe metadata fetching

## Context

Saved URLs are untrusted. Metadata fetching must not reach private services, localhost or cloud metadata, including through redirects and DNS rebinding.

## Decision

[safeFetch](../../backend/src/integrations/fetcher.ts) accepts HTTP/HTTPS without credentials, on ports 80/443 only. Reject non-public DNS answers and literal IPs, including private, loopback, link-local/metadata, CGNAT, multicast, reserved and IPv4-mapped IPv6 ranges. Pin Undici's socket lookup to a validated IP while preserving Host/TLS hostname verification. Revalidate every redirect, allowing at most three.

A five-second deadline covers DNS, HTTP and streaming; abort above 2 MiB. Allow HTML/JSON only. Send `ArchiveBot/1.0 (+https://secondbrain-mocha.vercel.app)` without authentication/cookies. Cleanup never waits for an untrusted stream cancellation promise.

Use oEmbed first, then HTML Open Graph/Twitter/title/description parsing. Do not execute embed markup or discover arbitrary endpoints. Instagram is skipped; thumbnail URLs are metadata only, not backend downloads.

Endpoint documentation checked 2026-12-18; tests never call these providers:

| Provider | Endpoint | Reference |
| --- | --- | --- |
| YouTube | `https://www.youtube.com/oembed` | [Provider registry](https://oembed.com/providers.json) |
| Spotify | `https://open.spotify.com/oembed` | [Spotify docs](https://developer.spotify.com/personal/documentation/embeds/reference/oembed) |
| X | `https://publish.x.com/oembed` | [X docs](https://docs.x.com/x-for-websites/oembed-api) |

## Alternatives

Default fetch after a DNS check leaves a second-resolution gap. Headless browsing executes unnecessary untrusted content; a separate egress proxy adds infrastructure. Neither is used.

## Consequences

Conservative limits can reject usable links. Canonicalization is not a security boundary. Provider failures store fixed safe messages, never raw URLs/bodies/errors. No authenticated fetching or JavaScript rendering is supported.

[Fetcher tests](../../backend/test/fetcher.test.ts) mock fetch/DNS and check IP pinning, redirects, size and timeouts. [Enrichment tests](../../backend/test/enrichment.test.ts) use fixtures. The suite blocks external fetch/DNS and MongoDB runtime downloads; [CI](../../.github/workflows/ci.yml) prepares the test binary first. Only in-memory MongoDB and existing loopback HTTP test traffic are permitted.
