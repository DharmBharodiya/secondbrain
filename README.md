# Archive

Archive is a personal knowledge library for collecting links, images and quotes, finding them again through search, and asking AI about saved items. Rich previews and public boards turn a collection into something you can revisit and share. Built with React, TypeScript and Express. [Live app](https://secondbrain-mocha.vercel.app) · **Demo: create an account.**

## What you can do

- Save links, images and quotes with live previews.
- Search by words and by meaning across titles, notes, tags and link previews.
- Paste the address of an image to keep the image itself ([how it works](docs/IMAGE_LINKS.md)).
- Browse and search by the colors of images and link previews ([how it works](docs/COLOR_SEARCH.md)).
- Star items in your own collection.
- Share a public board with comments; anyone can read, signed-in visitors can comment.
- Ask AI about your saved items.
- Connect AI assistants such as Claude Code, so they can search your archive and save to it ([MCP server](docs/MCP.md)).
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
- **Cursor pagination and indexes:** library and stars use a `createdAt`/`_id` cursor; integration tests verify stable pages and unhinted `explain()` plans containing `IXSCAN`. [Pagination tests](backend/test/pagination.test.ts) · [index tests](backend/test/indexes.test.ts).
- **Hybrid search:** a weighted text index and per-user vector search, combined with Reciprocal Rank Fusion, with match reasons and a word-only fallback when the AI provider is unavailable. An [offline evaluation](docs/SEARCH_EVAL.md) compares it with simpler methods. [Service](backend/src/modules/search/service.ts) · [tests](backend/test/hybridSearch.test.ts) · [what is sent to Gemini](docs/PRIVACY.md).
- **Typed API client:** shared `request<T>`/`ApiError` handles the backend error envelope, abort signals and centralized 401 recovery. [Client](frontend/src/api/client.ts) · [contract tests](frontend/test/client.test.ts).
- **Image optimization:** recorded 1920px hero assets went from **7,868,049 → 52,118 bytes** (light) and **13,138,988 → 94,710 bytes** (dark), using AVIF with WebP fallbacks. [Measurements and method](docs/PERFORMANCE.md#image-bytes-per-theme); these are asset sizes, not live latency benchmarks.
- **CI:** clean installs, typechecks, tests and builds for both apps, plus frontend lint; npm and MongoDB test binaries are cached. [GitHub Actions workflow](.github/workflows/ci.yml).

## Tech stack

| Layer | Technologies |
| --- | --- |
| Web | React, TypeScript, Vite, React Router, TanStack Query |
| UI | Tailwind CSS, Radix Dialog/Popover, Framer Motion |
| API | Node.js 22, Express 5, Zod, JWT, bcrypt, Pino |
| Data and providers | MongoDB/Mongoose, Cloudinary, Gemini |
| Quality | Vitest, Supertest, MongoDB Memory Server, Testing Library, axe-core, ESLint |
| Delivery and assets | GitHub Actions, Render, Vercel, Sharp, AVIF/WebP |

## Local setup

Use Node.js 22 (see [.nvmrc](.nvmrc)) and npm. From a clone, create `backend/.env` from [its template](backend/.env.example) **only if it does not already exist**, then replace the placeholders. Use a separate `archive_dev` database, a JWT secret of at least 32 characters, and your Cloudinary/Gemini credentials. Set the allowed origin and public app URL to your local frontend origin. The frontend uses the localhost API in development; [its template](frontend/.env.example) is available for an override.

From the repository root, in PowerShell (five commands; run the last two in separate terminals):

```powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
npm.cmd --prefix backend run migrate:up -- --confirm-db archive_dev
npm.cmd --prefix backend run dev
npm.cmd --prefix frontend run dev
```

Open the URL printed by Vite. For an existing database, follow the [backup and dry-run procedure](docs/MIGRATIONS.md) before applying migrations.

### Environment variables

Names only; required settings and optional defaults are documented in the linked templates and [backend validation](backend/src/config/env.ts). `JWT_SECRET` takes precedence over its compatibility alias `JWT_SECRET_USER`. `VITE_API_URL` is required for production builds; frontend environment settings are public.

| Scope | Names |
| --- | --- |
| Backend required | `MONGODB_URI`, `JWT_SECRET` or `JWT_SECRET_USER`, `CLOUD_NAME`, `API_KEY`, `API_SECRET`, `CORS_ORIGINS`, `PUBLIC_APP_URL` |
| Backend optional | `GEMINI_API_KEY` (without it, Ask is unavailable and search matches words only), `NODE_ENV`, `PORT`, `TRUST_PROXY`, `CLOUDINARY_FOLDER`, `BCRYPT_COST`, `JWT_TTL`, `UPLOAD_MAX_BYTES`, `INBOX_DAYS`, `ASK_MODEL`, `EMBEDDING_MODEL`, `EMBEDDING_DIMS`, `SEARCH_MIN_SIMILARITY`, `SEARCH_LEXICAL_WEIGHT`, `SEARCH_LEXICAL_TOP`, `ECHO_MIN_SIMILARITY` |
| Frontend production build | `VITE_API_URL` |

## Testing and builds

The [CI workflow](.github/workflows/ci.yml) runs these checks after clean installs. Integration tests use in-memory MongoDB and mock external providers; they do not need local credentials. The frontend build URL below is the same dummy value used by CI.

```powershell
npm.cmd --prefix backend run typecheck
npm.cmd --prefix backend test
npm.cmd --prefix backend run build
npm.cmd --prefix frontend run typecheck
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend test
$env:VITE_API_URL = "https://api.example.invalid/api/v1"
npm.cmd --prefix frontend run build
```

### Search evaluation

`eval:embed` calls the real Gemini API for texts without a stored vector, with synthetic text only, and reads `GEMINI_API_KEY` from the environment or `backend/.env`. `eval:search` is offline: it rewrites [docs/SEARCH_EVAL.md](docs/SEARCH_EVAL.md) and records `backend/eval/baseline.json` if there is none. Commit the vectors file, baseline and report together; CI then fails if hybrid search gets worse. After an intended change, use `eval:search -- --update-baseline`. Settings are chosen on the dev queries; `eval:search -- --holdout` scores the held-out queries, once, after settings are final. For another model, set `EMBEDDING_MODEL` for both commands.

```powershell
npm.cmd --prefix backend run eval:embed
npm.cmd --prefix backend run eval:search
```

`eval:echoes` is also offline. It checks the similarity threshold for related items on half of the same items and rewrites [docs/ECHOES_EVAL.md](docs/ECHOES_EVAL.md); CI runs it with `--check`. After an intended change, use `eval:echoes -- --update-baseline`. The other half was scored once, with `--half-b`.

`eval:colors` checks color extraction on images it makes itself, and rewrites the results in [docs/COLOR_SEARCH.md](docs/COLOR_SEARCH.md); CI runs it with `--check`.

## Project structure

```text
backend/
  src/                  # App/server, routes, models, middleware, migrations
  scripts/              # Migration CLI and compiled-server smoke check
  eval/                 # Offline search evaluation: fixtures, queries, scripts
  test/                 # Integration and regression tests
frontend/
  src/                  # Pages, components, content providers, typed API client
  test/                 # Component, client and accessibility tests
  design-source/        # Original images, outside the application bundle
docs/                   # Security, migrations, operations, performance, ADRs
scripts/                # Image optimization script
.github/workflows/      # CI
render.yaml             # Backend deployment Blueprint
```

Further reading: [operations](docs/OPERATIONS.md), [dependency audit](docs/DEPENDENCY_AUDIT.md), and the [roadmap](docs/ARCHIVE_PRODUCT_TRANSFORMATION_ROADMAP.md). The roadmap and [original audit](docs/ARCHIVE_COMPLETE_TECHNICAL_KNOWLEDGE_BASE.md) include historical findings and future work; they are not a checklist of shipped features.

Architecture decisions: [001 Auth](docs/adr/001-jwt-token-version.md) · [002 Hosting](docs/adr/002-render-vercel-hosting.md) · [003 Migrations](docs/adr/003-migration-runner.md) · [004 Pagination](docs/adr/004-cursor-pagination.md) · [007 Vector search](docs/adr/007-vector-search.md).
