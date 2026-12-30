# Operations

## Health and shutdown

Health endpoints are at the server root, outside `/api/v1`, and require no authentication:

| Endpoint | Meaning | Response |
| --- | --- | --- |
| `GET /healthz` | The process can serve HTTP; no database query is made. Use for liveness. | 200 `{ "status": "ok" }`, even after a database disconnect. |
| `GET /readyz` | Mongoose's current connection state is connected (`readyState === 1`). Use for readiness/traffic admission. | 200 `{ "status": "ready" }`; otherwise 503 `{ "status": "not_ready" }`. |

Startup validates configuration and awaits database connection before listening. An initial connection failure prevents HTTP from listening, so probes may receive connection refusal during startup. Readiness is a connection-state check, not an active ping or provider health check. A Cloudinary/Gemini outage does not change it.

SIGINT/SIGTERM stop accepting HTTP traffic and close the HTTP server. The existing close callback disconnects Mongoose after requests drain. Allow a deployment grace period for in-flight requests. Run release migrations and the backup/restore rehearsal described in [MIGRATIONS.md](MIGRATIONS.md) before starting the new production API. No live probes or real database operations were executed for this change.

## Structured logs and request IDs

The backend uses `pino` with `pino-http`. Set `NODE_ENV=production` for newline-delimited JSON on stdout. Development uses `pino-pretty`, installed as a development dependency. The default logger is silent in tests; logging tests inject a writable capture stream. The logger initializes after startup settings have loaded. Migration CLI status/count output stays plain text, with the database name printed once; migration warnings use the logger.

Each HTTP request receives `x-request-id` in its response. An incoming value of 1–128 ASCII letters, digits, underscores or hyphens is accepted; otherwise a new UUID is generated. The response header is exposed to allowed CORS origins. It is a correlation label, not authentication evidence. Authentication stores the verified user ID separately as internal `req.userId`, preserving the request ID through authenticated handlers and per-user rate limits.

Request logs include the request ID, method, route template, status and duration (`responseTime`, milliseconds). Request/response bodies, arbitrary headers and URL query strings are omitted. Sensitive structured keys such as passwords, tokens, authorization, cookies, secrets and API keys are redacted, including nested plain objects. Never add submitted bodies, raw provider payloads or secret-bearing strings to log messages. Known environment secrets and URI credentials are also scrubbed from startup diagnostics.

Error middleware logs `Request failed` with the same request ID and error class/code, then returns the existing safe error envelope. Production middleware logs omit stacks and raw error messages because those can contain submitted values. Development may include stack frames, excluding the raw first-line error message. Startup logs retain their safe category and reason: configuration key names/rules, database name and redacted reason, or general error name/reason. Startup stacks are emitted only outside production. A failed request can produce both an error record and an HTTP completion record; correlate them using the request ID.

For example, a synthetic completion record may contain:

```json
{"level":30,"requestId":"triage-001","req":{"method":"GET"},"route":"/content","res":{"statusCode":200},"responseTime":12,"msg":"request completed"}
```

Pino levels are numeric: 30 = info, 40 = warning, 50 = error. Records also include time, process ID and hostname. Search your platform's stdout logs by `requestId`; use the response header from the failed browser request when reporting a problem. For a locally saved JSON log, PowerShell can filter records without another tool:

```powershell
Get-Content .cache/backend.jsonl | ConvertFrom-Json | Where-Object { $_.requestId -eq 'triage-001' }
```

Use structured fields such as `category`, `event`, `requestId`, status and error type rather than searching for user payloads. Do not copy credentials or full environment files into bug reports.

## Upload cleanup and migration 004

New uploads retain `imageUrl`, `imagePublicId` and `imageResourceType`. If persistence fails after upload, the API attempts a compensating Cloudinary destroy. Deleting owned content removes its stars before attempting asset deletion. Deletion requests invalidate Cloudinary delivery caches. Provider failures are logged, recorded for a retry and do not prevent the content-delete success response or mask the original create failure. Legacy items without public IDs do not trigger guessed asset deletions.

An `asset_cleanup_failed` event includes the asset public ID, resource type and request ID. The asset is also recorded in the `pending_asset_deletions` collection, whose `_id` is `<resource type>:<public ID>`, and a `delete-asset` job retries it. This covers deleted items, deleted accounts and uploads that could not be saved.

Retries wait about 5, 10, 20 minutes and so on, up to a day, for about seven days from the first failure. A successful retry removes the record. After the last attempt the record is kept with `status: "failed"` and `asset_deletion_abandoned` is logged; it is not retried again. Retries need a running worker (`WORKER_ENABLED`); the ten-minute sweep queues any overdue record that has no job.

For a failed record, or an `asset_cleanup_not_recorded` event (the database was unavailable too, so nothing will retry it unless it came from an account deletion), verify that the asset is no longer referenced by content, delete it through a trusted Cloudinary operator session, then remove the record. Do not delete an asset solely because its name resembles a failed upload. Provider payloads and credentials are omitted from cleanup logs.

Migration 004 backfills metadata conservatively, reports unresolved URLs, and supports metadata rollback without contacting Cloudinary. See [MIGRATIONS.md](MIGRATIONS.md) for counts, backups, prerequisites and commands.

## Data export

`GET /api/v1/export` requires authentication and is limited to five requests per hour per user. Settings → **Export my data** downloads `archive-export-YYYY-MM-DD.json` (UTC date). The response is an attachment with `Cache-Control: no-store`.

The JSON includes `schemaVersion`, `exportedAt`, the profile (`username`, `sharedQuote`, and the AI and Revisit settings), every owned content item in the existing DTO shape with its triage and Revisit dates, owned/live `starredItemIds`, board settings (`enabled`, `path`), Ask `conversations` (title, dates and messages, with the IDs of cited items), and `echoDismissals` (the two item IDs and the date). It includes all items rather than the first Library page. Foreign/orphan stars are excluded. Passwords, token versions, auth tokens, provider credentials and ownership internals are not included. The export is a data portability file, not a complete database/provider backup or a restorable import format.

The existing in-memory rate-limit store is per process. Multiple server/serverless instances each have their own allowance; enforcing one global quota requires a shared store. This limitation also applies to the existing signin/signup/Ask/content limits.

## Ask

`POST /api/v1/ask` with `{ question, conversationId? }` answers from the caller's own items and returns `{ answer, citations, confidence, conversationId }`. The contract is in [`shared/ask.ts`](../backend/src/shared/ask.ts). `GET /ask/conversations`, `GET` and `DELETE /ask/conversations/:id` are owner-only.

`GET /content/:id` returns one of the caller's own items; the panel uses it to open a cited source.

- **Cancelling:** if the caller disconnects before the answer is ready, nothing is stored. The question still counts towards the limits, and a model call already under way is not stopped.
- **Limits:** 30 requests per hour and 100 per day per user, held in memory per process like the other limits, so **a restart resets the daily count**.
- **Timeouts:** each model call may take 30 seconds, and a timeout or busy reply is retried once, so a caller normally waits a minute at most. An unreadable reply is asked for again, which can add to that. Rewriting a follow-up question gets 5 seconds and no retry.
- **Errors:** `validation` or `invalid_id` (400), `ai_unavailable` (403 when the user turned AI off, 503 without a key), `not_found` (404), `rate_limited` (429, the user's own quota), `provider_busy` (503, including Gemini's rate limit) and `timeout` (504).
- **Logs:** each model call logs `purpose` (the prompt version), `model` and `usage` (`input`, `output`, `total` tokens). Questions, answers and items are never logged. `Ask reply needed correction` means the model cited items it was not given (`droppedRefs`) or gave no usable reply.
- **Rendering:** treat `answer` as untrusted Markdown with raw HTML disabled, and `quote` as plain text.

## Echoes

`GET /api/v1/content/:id/echoes` returns up to three of the caller's own items whose stored vectors are at least `ECHO_MIN_SIMILARITY` similar ([how it was chosen](ECHOES_EVAL.md)), closest first: `{ status, echoes: [{ item, similarity, reason }] }`. The contract is in [`shared/echoes.ts`](../backend/src/shared/echoes.ts). It never calls Gemini.

- **Status:** `ready`, `pending` (the item has no vector from the current model yet; without a worker or a `GEMINI_API_KEY` it stays that way) or `unavailable` (the user turned AI features off).
- **Left out:** the item itself, other saves of the same link, dismissed pairs, and archived items.
- **Dismissing:** `POST /content/:id/echoes/:otherId/dismiss` hides the pair in both directions. There is no undo in the API.
- **Limits:** 60 requests per minute per user, shared by both routes.

## Revisit

The daily list, its rules, actions and API are described in [REVISIT.md](REVISIT.md). It makes no external calls and needs no worker. Lists expire after seven days through the index from migration 015.

## Connected apps (MCP)

`/api/v1/mcp`, its tools, limits and security model are described in [MCP.md](MCP.md). It needs no settings of its own. `MCP tool failed` in the logs names the tool and the kind of error; `MCP request rejected` means a client sent something the protocol does not allow.

## Local validation — 2026-12-18

Both repositories remained on `dev/m3-data`. Bug regressions were run red before the fixes, then green. The full local CI sequence passed:

| Folder | Commands and results |
| --- | --- |
| Backend | `npm ci`, `npm run typecheck`, `npm test` (**160 tests in 27 files**), `npm run build`: passed. The CLI also passed `npx tsc --noEmit --module nodenext --target esnext --strict --skipLibCheck scripts/migrate.ts`. |
| Frontend | `npm ci`, `npm run typecheck`, `npm run lint` (zero errors/warnings), `npm test` (**130 tests in 19 files**), `npm run build`: passed. |

Installs used `MONGOMS_DISABLE_POSTINSTALL=true`, matching CI. The first logger dependency install failed because the sandbox could not reach the npm registry; retrying with approved registry access succeeded. Frontend clean install emitted a non-blocking EPERM cleanup warning for the optional WASM binding's `@emnapi/core` directory, but exited successfully and all checks passed. No existing process was stopped.

Captured production logs prove that signin passwords, cookies, authorization values, query tokens and response tokens are absent. Tests also cover incoming/generated request IDs through authentication, error correlation and removal of stacks from both explicit and automatic production error records. The final backend suite and build passed again after that automatic-error regression was fixed.

Integration tests used in-memory MongoDB and mocked Cloudinary; startup/CLI unit tests mocked connections. No real migration, database connection, provider request, live server, backup or restore was run. The `.env` file stayed gitignored and unchanged; protected user-edited frontend files were unchanged. Migration 004 still requires an operator's backup, dry-run review and confirmed release execution.
