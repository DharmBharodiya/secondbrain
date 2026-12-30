# Authentication and request limits

Startup loads `backend/.env` only in `src/server.ts`, validates configuration, and awaits the database connection before listening. Invalid configuration reports key names only and exits with status 1. The application factory can be tested without starting the production listener.

Required settings are `MONGODB_URI`, `JWT_SECRET` (or compatibility key `JWT_SECRET_USER`, at least 32 characters), `CLOUD_NAME`, `API_KEY`, `API_SECRET`, `GEMINI_API_KEY`, `CORS_ORIGINS` (comma-separated origins), and `PUBLIC_APP_URL`. Defaults are port 8000, JWT lifetime `7d`, bcrypt cost 12, upload configuration maximum 10 MB, and `TRUST_PROXY=false`. Upload configuration alone does not add file-size enforcement; that is a separate milestone fix.

New tokens use HS256, expiry, a user subject, and a token version. Legacy tokens without these claims are rejected; the rollout signs existing sessions out once. Password changes increment the version and return a fresh token to keep the requesting session signed in. They also revoke all of the user's [access tokens for connected apps](MCP.md): each token stores the version it was created under and stops matching with the same write, and is then marked as revoked. The response has `appsDisconnected: true` if any was still active. Existing user records without a stored version are treated as version zero; no data migration is required. Successful signin upgrades bcrypt hashes below the configured cost without downgrading stronger hashes.

| Route | Limit | Key |
| --- | --- | --- |
| `POST /signin` | 10 per 15 minutes | IP |
| `POST /signup` | 5 per hour | IP |
| `POST /ask` | 30 per hour and 100 per day | Authenticated user ID |
| `POST /content` | 60 per hour | Authenticated user ID |
| `DELETE /user` | 5 per 15 minutes | Authenticated user ID |
| `PUT /password` | 5 per 15 minutes | Authenticated user ID |
| `POST /tokens` | 20 per hour | Authenticated user ID |

Limits include failed requests. Per-user limits run after authentication, and the content limit runs before uploads. All rejections return HTTP 429 with `{ "error": { "code": "rate_limited", "message": "Too many requests. Please try again later." } }`.

The default in-memory stores are **per process**. Multiple instances each have their own counters; process restarts and serverless cold starts reset them. Distributed/serverless deployment needs a shared store for an aggregate limit. `TRUST_PROXY` defaults to false; only enable it behind a proxy that overwrites forwarded client-IP headers and whose network path is controlled. An incorrect proxy setting can undermine IP limits.

Regression tests use an isolated in-memory MongoDB and synthetic configuration, never the development database or local secrets. Standard test bcrypt cost is 4; one upgrade fixture uses target 5 to verify a cost-4 hash is upgraded.
