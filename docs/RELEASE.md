# Release runbook

The capture UI imports the platform-only `backend/src/shared/urls.ts` module for URL detection and display titles. Keep Vercel's **Include source files outside of the Root Directory in the Build Step** setting enabled when using `frontend/` as the project root ([Vercel monorepo documentation](https://vercel.com/docs/monorepos/monorepo-faq)). This module has no database, environment or Node-only imports; backend dependencies are not needed by the frontend build.

Target: the outer GitHub repository, Vercel frontend project `secondbrain-mocha.vercel.app` with root directory `frontend/`, and a Render free Node web service with root directory `backend/`. This guide is for operator execution; the agent has not pushed or deployed anything.

## Environment variables

Store backend credentials in Render, never in Vercel or Git. Templates contain placeholders only. Keep local `backend/.env` on `archive_dev`; production targets the separate `secondbrain` database through release environment injection.

| Setting | Release configuration |
| --- | --- |
| `MONGODB_URI` | Render secret: Atlas connection string explicitly naming `secondbrain`. |
| `JWT_SECRET_USER` / `JWT_SECRET` | One random secret of at least 32 characters. Blueprint prompts for the compatibility name; the optional canonical name takes precedence if both exist. Rotating the effective secret signs everyone out once. |
| `CLOUD_NAME`, `API_KEY`, `API_SECRET` | Cloudinary account and credentials, entered in Render. |
| `GEMINI_API_KEY` | Optional Gemini credential, entered in Render. Without it the server logs one startup warning, Ask is unavailable and search matches words only. |
| `CORS_ORIGINS` | Exact allowed frontend origin: `https://secondbrain-mocha.vercel.app`; comma-separate any additional explicitly approved origins. |
| `PUBLIC_APP_URL` | `https://secondbrain-mocha.vercel.app`. Required by startup validation. |
| `NODE_ENV`, `TRUST_PROXY`, `NODE_VERSION` | Render: production mode, one trusted proxy hop (`1`), and Node major 22. |
| `PORT` | Supplied by Render; do not hardcode it in the Blueprint. Local schema default is 8000. |
| `CLOUDINARY_FOLDER`, `BCRYPT_COST`, `JWT_TTL`, `UPLOAD_MAX_BYTES`, `INBOX_DAYS` | Optional backend overrides; defaults are `archive`, `12`, `7d`, `10485760`, and `14` (days a new item stays in the Inbox, 1–365). |
| `ASK_MODEL` | Optional Gemini model for `POST /ask`; the default is `gemini-3.1-flash-lite-preview`. Run `npm run eval:ask` before changing it. |
| `EMBEDDING_MODEL`, `EMBEDDING_DIMS`, `SEARCH_MIN_SIMILARITY`, `SEARCH_LEXICAL_WEIGHT`, `SEARCH_LEXICAL_TOP`, `ECHO_MIN_SIMILARITY` | Optional search and Echoes settings; defaults are `gemini-embedding-2`, `768`, `0.65`, `0.25`, `50` and `0.74`. Changing the model or dimensions requires [re-embedding](MIGRATIONS.md). Read [PRIVACY.md](PRIVACY.md) before enabling the worker for real users. |
| `VITE_API_URL` | Vercel build setting: `https://<actual-render-host>/api/v1`. Public API URL only; rebuild/redeploy after changing it. |

`NODE_VERSION` is a hosting setting rather than an application-schema field. The backend and frontend examples list all application settings; the backend comments show optional defaults.

## Hybrid search release order

1. **Run migration 010** against the release database, from a checkout of `feat/hybrid-search`, using `--to 010-hybrid-search`. The previous version can stay live.
2. **Merge** to `main`.
3. **Wait for the deploy.** `render.yaml` sets `autoDeployTrigger: off`, so start the Render deploy yourself unless the dashboard is configured differently. Continue once `/readyz` returns 200 from the new version and Render shows the old instance has stopped.
4. **Run migration 011**, which enqueues the embedding jobs. It needs `WORKER_ENABLED=true` and `GEMINI_API_KEY` on the server, and sends item text to Gemini: read [PRIVACY.md](PRIVACY.md) first.

Take a backup and do a dry run before each migration. Commands and recovery steps are in [MIGRATIONS.md](MIGRATIONS.md#order-for-releasing-010-and-011).
