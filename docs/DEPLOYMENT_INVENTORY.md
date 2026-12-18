# Deployment inventory

Inspected 2026-12-18, from `C:\ADIT\SecondBrain-dev` only. Both repositories are on `dev/m3-data`. This report is the only added file; it is not committed. No application/configuration changes, installs, builds, tests, servers, database/provider requests, fetches, or remote queries were performed. Actual `.env` files were not inspected.

## 1. Deployment configuration

| Item | Repository/filesystem evidence |
| --- | --- |
| `vercel.json` | Not found. |
| `.vercel/` | Not found, including ignored project directories. |
| Serverless `api/` directory | None at root or backend. `frontend/src/api/` exists, but contains browser client/types/cache/download helpers, not serverless functions. |
| `render.yaml` / `render.yml` | Not found. |
| `railway.json` / `railway.toml` | Not found. |
| `Procfile` | Not found. |
| `Dockerfile` / Dockerfile variants | Not found. |
| `netlify.toml` | Not found. |
| GitHub workflows | `.github/workflows/ci.yml` only: checks on push/pull request, installs, backend typecheck/test/build, frontend typecheck/lint/test/build, npm and MongoDB test-binary caching. No deployment step. |

Searches covered tracked and ignored project files, including generated output and design assets, excluding Git internals, installed dependencies and caches. Neither original branch snapshot contains deployment configuration, serverless API directories or deployment workflows either.

Current runtime evidence: `backend/package.json` builds with `tsc -b` and starts `node dist/server.js`; `backend/src/server.ts` connects to MongoDB before calling `buildApp().listen(...)`. `backend/src/app.ts` exports an app builder, but no hosting adapter/serverless handler is configured. Frontend builds with `tsc -b && vite build`; `frontend/vite.config.ts` configures plugins and an alias, with no API proxy or hosting configuration. Both package manifests constrain Node to major 22; root `.nvmrc` selects that major.

Documentation discusses deployment considerations and possible hosting/supervision arrangements, but does not establish an actual deployed provider. Live provider, domain, dashboard-side settings and production topology cannot be determined from this repository.

## 2. Original branch state

“Original” means these local historical refs, not the separate original workspace:

| Snapshot | Commit | Frontend API configuration |
| --- | --- | --- |
| Outer `main` (also cached `origin/main`) | `02ccb074bc33fa0e2eb5d1c6c0347843b3a4265b` | `main:frontend/src/config/config.ts` exports `BACKEND_URL = "http://localhost:8000/api/v1"`. |
| Nested frontend `master` | `17cd1005c7e7407787d8dac5364e286a1ed4ae50` | `master:src/config/config.ts` exports the identical hardcoded `BACKEND_URL`. |

The original services imported `BACKEND_URL`; neither snapshot read `VITE_API_URL`. `BACKEND_URL` was a source constant, not an environment variable. No hosted backend URL was found in those API configurations.

Original backend entry: `main:backend/src/index.ts` creates Express and calls `app.listen(8000)`. It does not export an app or serverless handler. The original package's `dev` script was `tsc -b && node dist/index.js`; there was no dedicated production `start` script or repository-declared serverless entry point.

Current frontend requests use `frontend/src/api/client.ts`, which reads `VITE_API_URL` and retains the same localhost fallback. The compatibility constant in `frontend/src/config/config.ts` also reads it; current services use the client instead of importing that constant.

## 3. Remotes and default branches

| Repository | Remote | URL, credentials removed | Remote default branch |
| --- | --- | --- | --- |
| Outer | `origin` | `https://github.com/DharmBharodiya/secondbrain.git` | **Unknown from local metadata.** Cached `origin/main` exists and matches local `main`, but no `origin/HEAD` symbolic ref records the remote default. |
| `frontend/` | None configured | None | Not applicable: no remote or remote-tracking refs. Local historical branch is `master`; that does not establish a remote default. |

No remote was contacted. A branch being named `main`, or tracking `origin/main`, does not independently prove the remote's current default branch.

Inspected current heads: outer `82941e929c68becc07f436d119de88d8f55e3c75`; frontend `617726b235cf6f92a0b50cdda8dca8d50ff576fb`.

## 4. Current environment variable names

Names only; no current/example secret values are included. “New” means newly referenced by project source or examples compared with outer `main` (frontend also checked against nested `master`), not necessarily new to an external hosting platform.

Backend source of truth: `backend/src/config/env.ts`.

| Variable | Current requirement | New since original `main`? |
| --- | --- | --- |
| `MONGODB_URI` | Required | No |
| `JWT_SECRET` | Canonical secret; one of this or its alias is required | Yes |
| `JWT_SECRET_USER` | Compatibility alias when the canonical name is absent | No |
| `CLOUD_NAME` | Required; also used by migration 004 | No |
| `API_KEY` | Required | No |
| `API_SECRET` | Required | No |
| `GEMINI_API_KEY` | Required | No |
| `CORS_ORIGINS` | Required | Yes |
| `PUBLIC_APP_URL` | Required by startup validation, even though no runtime consumer was found | Yes |
| `NODE_ENV` | Optional, schema default | Yes |
| `PORT` | Optional, schema default | Yes |
| `TRUST_PROXY` | Optional, schema default | Yes |
| `CLOUDINARY_FOLDER` | Optional, schema default | Yes |
| `BCRYPT_COST` | Optional, schema default | Yes |
| `JWT_TTL` | Optional, schema default | Yes |
| `UPLOAD_MAX_BYTES` | Optional, schema default | Yes |

If both secret names are present, the canonical name takes precedence. They are alternatives, not two separate required secrets.

`backend/.env.example` currently lists only `JWT_SECRET_USER` and `MONGODB_URI`, as it did on original `main`. It omits six other mandatory startup names: `CLOUD_NAME`, `API_KEY`, `API_SECRET`, `GEMINI_API_KEY`, `CORS_ORIGINS`, `PUBLIC_APP_URL`. This inventory does not change the example.

Frontend source/example: `frontend/src/api/client.ts`, `frontend/src/config/config.ts`, `frontend/.env.example`.

| Variable | Current requirement | New since original snapshots? |
| --- | --- | --- |
| `VITE_API_URL` | Optional in code because of the localhost fallback; needed to select a hosted API endpoint | Yes |

No additional frontend application environment names were found. `BACKEND_URL` is not an environment variable. CI separately sets `MONGOMS_DISABLE_POSTINSTALL`; it is a new test-install control, not an application startup requirement. The backend secret names above are not frontend settings.

## Verification and unresolved facts

Evidence came from filesystem/name searches, current source/manifests/examples, `git show`, `git ls-tree`, local refs, and sanitized remote configuration. Typecheck, tests, lint and builds were intentionally not run for this inventory. Nothing was committed or pushed. The live hosting setup and outer remote's current default branch remain unverified because this inspection was repository-only.
