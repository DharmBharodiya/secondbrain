# Archive

Archive is a personal knowledge library for collecting links, images and quotes, finding them again through search, and asking AI about saved items. Rich previews and public boards turn a collection into something you can revisit and share. Built with React, TypeScript and Express. [Live app](https://secondbrain-mocha.vercel.app) · **Demo: create an account.**

## What you can do

- Save links, images and quotes with live previews.
- Search saved titles, notes, links and tag names.
- Star items in your own collection.
- Share a public board with comments; anyone can read, signed-in visitors can comment.
- Ask AI about your saved items.
- Export your content, stars, board settings and profile as JSON.

## Architecture

```mermaid
flowchart LR
  UI["React / Vite · Vercel"] -->|HTTPS JSON / Bearer JWT| API["Express · Render"]
  API --> DB["MongoDB Atlas"]
  API --> Images["Cloudinary"]
  API --> AI["Gemini"]
```

The browser calls the API; database and provider credentials stay on the backend. Hosting configuration: [Render Blueprint](render.yaml), [Vercel SPA routing](frontend/vercel.json), and [release environment notes](docs/RELEASE.md).

## Engineering highlights

- **Access control (S01/S02):** public responses allowlist user fields, and stars are owner-only. [Negative integration tests](backend/test/security.test.ts) check password-key leakage, foreign public/private IDs and invalid stored stars.
- **JWT lifecycle:** expiring HS256 tokens carry `sub`/`tv`; password changes bump `tokenVersion`, invalidate older sessions and return a fresh token. [Middleware](backend/src/middlewares/AuthMiddleware.ts) · [revocation tests](backend/test/auth.test.ts).
- **Guarded migrations:** tracked up/down migrations, dry-run plans and an exact `--confirm-db` write guard. [Runner](backend/src/migrations/runner.ts) · [CLI safety tests](backend/test/migrationSafety.test.ts) · [operator guide](docs/MIGRATIONS.md).
- **Cursor pagination and indexes:** library, stars and search use a `createdAt`/`_id` cursor; integration tests verify stable pages and unhinted `explain()` plans containing `IXSCAN`. [Pagination tests](backend/test/pagination.test.ts) · [index tests](backend/test/indexes.test.ts).
- **Typed API client:** shared `request<T>`/`ApiError` handles the backend error envelope, abort signals and centralized 401 recovery. [Client](frontend/src/api/client.ts) · [contract tests](frontend/test/client.test.ts).
- **Image optimization:** recorded 1920px hero assets went from **7,868,049 → 52,118 bytes** (light) and **13,138,988 → 94,710 bytes** (dark), using AVIF with WebP fallbacks. [Measurements and method](docs/PERFORMANCE.md#image-bytes-per-theme); these are asset sizes, not live latency benchmarks.
- **CI:** clean installs, typechecks, tests and builds for both apps, plus frontend lint; npm and MongoDB test binaries are cached. [GitHub Actions workflow](.github/workflows/ci.yml).
