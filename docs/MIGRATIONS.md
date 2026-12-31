# Database migrations

M3 migrations are release operations, not application startup actions. Production uses `autoIndex: false`; run migrations during every release before starting the new API. Existing board hashes are preserved. No migration is run against a real database as part of automated tests.

## Back up and rehearse first

1. Schedule a maintenance window and stop application writes through your deployment controls. The migration lock coordinates migration runners only; it does not block API writes. Keep writes paused until migration verification completes.
2. Take a database-provider snapshot or a complete `mongodump` backup, including indexes and the `migrations`, `migration_001_stars_backup`, and `migration_004_assets_backup` collections if present. Store the backup securely, outside source control, and delete it within 30 days, as the [privacy page](PRIVACY.md#backups) promises. Keep each backup in its own folder in `C:\ADIT\backups`: [`scripts/prune-backups.ps1`](../scripts/prune-backups.ps1) lists the folders there that are older than 30 days, and deletes them only with `-Confirm`. There are no automatic backups, and nothing runs that script for you. Never paste connection strings into reports, shell history or logs.
3. Restore into a separate disposable database and check collection counts, representative content, existing board URLs and indexes. Rehearse both migration and rollback against that restored copy before production. Do not change the development `.env` away from `archive_dev`.

Example MongoDB Database Tools commands below are **operator instructions, not commands executed in this task**. Use a restricted-permission, gitignored YAML config file supported by the tools to provide credentials; these commands contain only database names and local paths:

```powershell
# Run from backend/. The config holds connection credentials; never commit it.
$backup = "C:\ADIT\backups\$(Get-Date -Format yyyy-MM-dd)-before-m3"
New-Item -ItemType Directory -Force $backup
mongodump --config .cache/mongotools.yml --db archive_dev --archive="$backup\archive_dev.gz" --gzip
# Restore into a separate database; never restore over the source for rehearsal.
mongorestore --config .cache/mongotools.yml --archive="$backup\archive_dev.gz" --gzip --nsFrom="archive_dev.*" --nsTo="archive_restore_check.*"
# List backup folders older than 30 days, then delete them. Another folder: -Path <folder>.
powershell -ExecutionPolicy Bypass -File ..\scripts\prune-backups.ps1
powershell -ExecutionPolicy Bypass -File ..\scripts\prune-backups.ps1 -Confirm
```

Validate the restored copy using an operator tool with an explicit target. The migration CLI accepts an environment-provided `MONGODB_URI`, which takes precedence over dotenv; it does not need JWT or provider API credentials. Migration 004 also requires `CLOUD_NAME` to verify ownership of legacy image URLs. For production, use the release environment's secret injection. Never print secret variables. MongoDB Database Tools must be installed separately. A backup is not considered verified until a restore has succeeded.

## Restoring a backup

A backup brings back every account deleted after it was made. The `account_deletions` collection lists the user ID and date of each deletion from the last 60 days, so that they can be deleted again. Restoring overwrites that collection too, so export it **first**:

1. Stop the API, so that no one can sign in to or view a restored account.
2. Export the current log. If the database can no longer be read, use the most recent export you have; later deletions are then unknown.
3. Restore the backup.
4. Import the log. `--mode upsert` keeps entries that are already there.
5. Run `migrate:status`, and apply any pending migrations.
6. Run `reapply-deletions`. It is a dry run that lists the accounts it would close, by ID. Then run it with `--confirm-db`.
7. Start the API with `WORKER_ENABLED=true`. The accounts are already closed; the ten-minute sweep queues the normal deletion of their data.

```powershell
# Run from backend/, with the intended database name in place of archive_dev.
mongoexport --config .cache/mongotools.yml --db archive_dev --collection account_deletions --out .cache/account_deletions.json
# ... restore ...
mongoimport --config .cache/mongotools.yml --db archive_dev --collection account_deletions --mode upsert --file .cache/account_deletions.json
npm.cmd run reapply-deletions
npm.cmd run reapply-deletions -- --confirm-db archive_dev
```

The output counts log `entries`, accounts `found` again, those still `open`, and those `closed` by this run. It is safe to repeat. Delete the exported file afterwards. These are operator instructions; tests use an in-memory database.

## Inspect, dry-run and apply

Use Node 22 and `npm ci` from `backend/`, including development dependencies (`tsx` runs the TypeScript CLI). The commands load startup settings from `backend/.env` when not supplied by the environment. **Status and dry-run still connect to the selected database**; they perform reads only. Do not use them as offline checks.

```powershell
npm.cmd run migrate:status
npm.cmd run migrate:dry
npm.cmd run migrate:up -- --confirm-db archive_dev
npm.cmd run migrate:status
```

The CLI prints the database **name**, never its URI. A write requires `--confirm-db` to match that name exactly, and confirmation is checked before connecting. For production, replace `archive_dev` in the command with the intended production database name. Dry-run lists counts of candidate document changes and missing indexes and writes no documents, migration records, backups or indexes. Existing named indexes are excluded from creation counts. On a partially completed migration, index creation is retryable and an existing compatible index may already be present.

All pending `up` plans are checked before the first migration writes. Duplicate board hashes are reported as a count of conflicting hash groups (`blockingDuplicates`), and halt the run without changing links or any earlier pending migration. Investigate those groups through a secure operator session; decide manually which board owns each existing capability URL and how to reconcile its comments. The tool never rotates, merges or deletes conflicting board links automatically.

Applied IDs and timestamps are stored in the `migrations` collection. Re-running `up` skips completed IDs. A temporary `__lock` record in that collection rejects concurrent writers. If a runner is killed, investigate the incomplete migration and ensure no runner remains active before manually clearing that lock. Do not delete all migration history. Keep the maintenance window open when a migration fails; multiple collections/index operations are not wrapped in a transaction, so failures may leave partial work. Inspect and retry before resuming traffic.

## Migration inventory and rollback

| ID | Up / dry-run counts | Down |
| --- | --- | --- |
| `001-stars` | Keep the lowest `_id` for each `(userId, contentId)` pair. Report duplicate records, orphan records and the distinct union to remove (counts may overlap). Back up removed documents in `migration_001_stars_backup`, remove them, then create unique `stars_user_content_unique` on `{userId:1, contentId:1}`. | Drop the unique index, restore saved documents with their original IDs, and clear the backup records. This intentionally restores duplicates/orphans. It cannot reconstruct new application changes made since migration; use the full backup for disaster recovery. |
| `002-boards` | Report conflicting hash groups and stop if any exist. Otherwise create unique `board_hash_unique` on `{hash:1}`. No link or comment values change. | Drop this unique index. Existing and new board hashes remain unchanged; rolling back does not regenerate legacy hashes. |
| `003-indexes` | Create `content_owner_created_id` on `{userId:1, createdAt:-1, _id:-1}`, `content_owner_public_created` on `{userId:1, sharing:1, createdAt:-1}`, and `comments_board_created` on `{shareId:1, createdAt:1}`. Also ensure the existing unique username, tag title and board owner indexes exist on fresh production databases now that automatic indexing is disabled (six index ensure operations). | Drop the three new query indexes only. Preserve pre-existing schema uniqueness constraints, including on fresh databases. No content/comment data changes. |
| `004-assets` | Report `candidates`, `backfill`, and `unparseable` counts for Cloudinary URLs without an asset ID. Report each unparseable URL with its content ID, omitting URL credentials/query/fragment. Back up existing metadata in `migration_004_assets_backup`, then set `imagePublicId` and `imageResourceType` for parseable URLs from the configured cloud only. | Restore the previous two metadata fields (including removing previously absent fields), only where the item still has the backfilled asset ID/type. Preserve subsequent asset changes and records that already had IDs. Clear backup records after restoration. No Cloudinary request is made. |

### Migration 005 credential cleanup

Migration `005-taglines` is a security cleanup: it compares each nonempty `sharedQuote` (including legacy surrounding whitespace) against the stored bcrypt password hash. Its dry-run reports **only** `clear`, the count of matching users; no usernames, phrases, passwords or hashes are printed. `up` clears matching taglines, retaining all other profile fields and password hashes. Conditional writes preserve concurrently changed profiles. Invalid or absent password hashes are skipped.

No plaintext backup is created for 005. Its `down` is intentionally a data no-op, reporting `clear: 0`: it removes the migration history entry through the runner but **never republishes an exposed credential**. A subsequent `up` can safely scan again. Existing exposed taglines remain public until an operator applies 005; deploy the guard and run this cleanup during the release maintenance window before restoring sharing traffic. If a real password was exposed, the owner should change it; clearing the tagline cannot undo prior disclosure.

### Rollback

Migration **006-jobs** creates four indexes: `jobs_due` on `{status:1, runAt:1}`, `jobs_lease` on `{lockedUntil:1}`, unique sparse `jobs_dedupe` on `{dedupeKey:1}`, and `jobs_done_ttl` on `{updatedAt:1}` with a seven-day TTL restricted to `status: done`. Dry-run reports missing-index counts. `down` drops these indexes and retains documents. Apply 006 before enabling production workers; set `WORKER_ENABLED=false` and drain workers before rollback. Failed jobs do not expire automatically. See [ADR 005](adr/005-background-jobs-in-mongodb.md) for delivery and recovery limits. Roll back 006 before the older migrations listed below.

Migration **007-canonical-urls** fills `canonicalUrl` for items that have a link but no canonical URL, using the same canonicalizer as new captures, and creates the **non-unique** `content_owner_canonical` index on `{userId:1, canonicalUrl:1}` (saving the same link twice is allowed). Dry-run reports `itemsToBackfill`, `invalidLinks` (left unchanged) and `indexesToCreate`. Stored links and timestamps never change. Duplicate warnings only find older items after 007 is applied. `down` drops the index and keeps the derived values.

Migration **008-enrichment-backfill** enqueues one `enrich-content` job for each item with a valid link that has no `enrichment.status`, or whose enrichment failed more than 24 hours ago. Dry-run reports `jobsToEnqueue` and `invalidLinks` (skipped). Jobs start three seconds apart (1,000 items take about 50 minutes), use the normal `enrich:<contentId>` dedupe key, and skip items that already have an active job. Content is not changed by the migration itself; the worker (`WORKER_ENABLED=true`) fills metadata later. `down` changes no data: queued jobs are left to finish.

Migration **009-save-intent-inbox** keeps existing items out of the new Inbox. Items without a `triagedAt` field get `triagedAt = createdAt` (or the timestamp in their ID when `createdAt` is missing), and items without `openCount` get 0. It creates `content_owner_triaged_created` on `{userId:1, triagedAt:1, createdAt:-1}` and `content_owner_intent_created` on `{userId:1, intent:1, createdAt:-1}`. Dry-run reports `itemsToTriage`, `openCountsToSet` and `indexesToCreate`. Content timestamps never change, and an explicit `triagedAt: null` (a new item waiting in the Inbox) is left alone. Apply it before starting the new API; until then, legacy items from the last `INBOX_DAYS` days appear in the Inbox. `down` drops both indexes and keeps the field values.

Migration **010-hybrid-search** prepares search and is **safe to run while the previous version is live**, because that version ignores everything it adds. It copies tag titles into the internal `tagNames` field (a text index cannot follow references), creates the weighted text index `content_text` on `contents` (prefixed by `userId`), and creates `embeddings_owner` on `{userId:1}` and unique `embeddings_content` on `{contentId:1}` in `embeddings`. No earlier migration creates a text index; MongoDB allows one per collection, so any other text index found is **dropped and replaced**, and `down` does not restore it. Dry-run reports `tagNamesToSet`, `indexesToCreate` and `textIndexesToReplace`. Content timestamps never change. Until 010 is applied, search falls back to substring matching. `down` drops the three indexes and keeps `tagNames` and stored embeddings.

Migration **011-embedding-jobs** must run **after the new version is deployed**. It enqueues one `embed-content` job per owned item, three seconds apart, except for items with an active embedding or enrichment job and items of users who turned AI features off. It first repairs `tagNames` for items that the previous version saved or edited after 010 ran. Dry-run reports `tagNamesToSet` and `jobsToEnqueue`. The jobs send item text to Gemini: read [PRIVACY.md](PRIVACY.md) first. `down` changes no data: queued jobs are left to finish.

Migration **012-account-deletions** creates the `account_deletions_ttl` index on `{deletedAt:1}`, which removes log entries 60 days after the deletion. Dry-run reports `indexesToCreate`. It is safe to run before or after the new version is deployed; until it runs, entries are kept but do not expire. `down` drops the index and keeps the entries. To roll back 011 for re-embedding, roll back 019, 018, 017, 016, 015, 014 and 013 (if applied) and then 012 first; `up` applies all of them again.

Migration **013-conversations** creates `conversations_owner_recent` on `{userId:1, updatedAt:-1}` and the TTL index `conversations_ttl` on `{updatedAt:1}`, which deletes Ask conversations 30 days after their last message. It is safe to run while the previous version is live, and must run before `POST /ask` is used in production: without it conversations are **never** deleted. `down` drops both indexes and keeps the conversations.

Migration **014-echo-dismissals** creates the unique index `echo_dismissals_pair` on `{userId:1, a:1, b:1}` in `echo_dismissals`, which holds the pairs of items users marked as not related. Dry-run reports `indexesToCreate`. It is safe to run while the previous version is live; run it before the new version is used, because without it a repeated request could store a pair twice. `down` drops the index and keeps the pairs.

Migration **015-revisit** creates four indexes for [Revisit](REVISIT.md): `content_owner_next_revisit` on `{userId:1, nextRevisitAt:1}` and `content_owner_archived` on `{userId:1, archivedAt:1}` in `contents`, and the unique `revisit_days_owner_date` on `{userId:1, date:1}` and TTL index `revisit_days_ttl` on `{createdAt:1}` (seven days) in `revisit_days`. Dry-run reports `indexesToCreate`. No item or user is changed: a missing field means the same as `null` or the default. It is safe to run while the previous version is live; run it before the new version is used, because without it two simultaneous first requests could store two lists for one day, and old lists are **never** deleted. `down` drops the indexes and keeps the fields and lists. The previous version ignores `archivedAt`, so after going back to it, archived items show in the Library again.

Migration **016-trails** creates two indexes for [Trails](TRAILS.md) in `trails`: `trails_owner_recent` on `{userId:1, updatedAt:-1}` and the unique `trails_slug` on `{slug:1}`. Dry-run reports `indexesToCreate`. It is safe to run while the previous version is live; run it before the new version is used. `down` drops the indexes and keeps the trails.

Migration **017-personal-tokens** creates two indexes for [access tokens](MCP.md) in `personal_tokens`: the unique `personal_tokens_hash` on `{tokenHash:1}` and `personal_tokens_owner` on `{userId:1}`. Dry-run reports `indexesToCreate`. It is safe to run while the previous version is live; run it before the new version is used. `down` drops the indexes and keeps the tokens, which the previous version ignores.

Migration **018-colors** adds [search by color](COLOR_SEARCH.md) to existing items. It creates the `content_owner_colors_created` index on `{userId:1, colorBuckets:1, createdAt:-1}` and queues one `extract-colors` job, three seconds apart, for each item with an uploaded image or a thumbnail whose colors are not known yet. Dry-run reports `indexesToCreate`, `jobsToEnqueue` and how many of those are `thumbnails` and `uploads`. It is safe to run while the previous version is live, whose worker leaves the jobs queued; items are matched only after the new version has processed them. The jobs download images from the sites they are on, and uploads from Cloudinary (this counts towards its bandwidth, and it makes a small copy of any upload that has none yet). `down` drops the index, and leaves palettes and queued jobs, which the previous version ignores. To try failed images again, roll back and apply again.

Migration **019-image-links** finds saved links that look like [images](IMAGE_LINKS.md), by their extension or because they are Google Images links, and queues one `convert-image-link` job for each, three seconds apart. Dry-run reports `jobsToEnqueue`, how many of those are `imageExtensions` and `googleLinks`, and `otherTypesSkipped`: links the user gave another type, such as quote, which are left alone. It prints counts only, never addresses. The migration itself changes no items. Each job checks what the address really answers and converts the item only if it is a supported image; otherwise the link stays as it was. The jobs download images from the sites they are on and add copies to Cloudinary, which counts towards its storage. It is safe to run while the previous version is live, whose worker leaves the jobs queued. `down` changes nothing: converted items stay images, with the old address in `sourceUrl`, and queued jobs are left. To stop waiting jobs, delete the `queued` jobs of this type. Running `up` again after a rollback queues the links that are still links.

### Order for releasing 010 and 011

`migrate:up` applies **every** pending migration, so stop at 010 with `--to`. Run both steps from a checkout of the new version, and replace `archive_dev` with the intended database name:

```powershell
# 1. Before merging, while the previous version is live
npm.cmd run migrate:dry -- --to 010-hybrid-search
npm.cmd run migrate:up -- --to 010-hybrid-search --confirm-db archive_dev
# 2. Merge. 3. Wait until the new API version is live and the old instance has stopped.
# 4. Then enqueue the embedding jobs
npm.cmd run migrate:dry
npm.cmd run migrate:up -- --confirm-db archive_dev
```

If 011 runs too early, the previous version's worker does not know the job type: it fails each job after five quick attempts. (From this version on, workers leave unknown job types queued.) No content is harmed. Once the new version is live, run `migrate:down` (which rolls back only 011, unless later migrations have been applied: run it once for each of those first) and then `migrate:up` to enqueue the jobs again.

To re-embed everything after changing `EMBEDDING_MODEL` or `EMBEDDING_DIMS`, roll 011 (and any later migrations, first) down and up again: unchanged items under the same model are skipped without a provider call.

`down` rolls back the **latest applied migration only**. Review its plan and confirm each rollback separately:

```powershell
npm.cmd run migrate:down -- --dry-run
npm.cmd run migrate:down -- --confirm-db archive_dev
npm.cmd run migrate:status
```

Repeat to roll back 019, then 018, then 017, then 016, then 015, then 014, then 013, then 012, then 011, then 010, then 009, then 008, then 007, then 006 (workers disabled), then 005 (no credential restoration), then 004, then 003, then 002, then 001. Keep API writes paused for rollback too. Deploy the compatible previous application version before restoring traffic. After rolling back a unique index, the current API's concurrency guarantees no longer hold. Back up both migration backup collections before deleting them or restoring an older database snapshot. If recovering from a partial rollback, inspect the indexes and saved records before retrying; never resume writes until the intended state is verified.

### Migration 004 parsing and review

Migration 004 supports standard `res.cloudinary.com/<CLOUD_NAME>/image/upload/...` URLs. Versioned URLs may include transformations before the version; folder names, encoded filenames and versionless plain upload paths are supported. Versionless transformation paths, other clouds, fetch URLs and unsupported delivery/resource paths are left unchanged and reported for review. Custom CDN domains cannot be reliably identified as Cloudinary and are excluded from candidates. Inspect the dry-run before applying; confirm mappings in the Cloudinary console for ambiguous items rather than guessing. A follow-up reviewed migration or explicit operator mapping is needed for unresolved items after 004 is recorded as applied; do not delete history to force a rerun.

Existing metadata is never rotated, `imageUrl` is retained, and the backfill does not change content timestamps. Rolling back metadata does not resurrect assets deleted later. Preserve a complete backup and the 004 backup collection until the release has been verified. Runtime upload/delete failures are described in [OPERATIONS.md](OPERATIONS.md).

## API paging and release verification

`GET /content` and `GET /star` always paginate, including calls without parameters: default `limit=50`, allowed range 1–100. Content is sorted by `createdAt` descending, then `_id` descending. Pass `nextCursor` back as `cursor` without interpreting it. The last page returns `nextCursor: null`. Invalid limits/cursors return a validation 400. With `color=<name or #hex>`, `GET /content` is ordered by how well the color matches instead, with cursors of its own ([COLOR_SEARCH.md](COLOR_SEARCH.md)). The star response retains `starredPosts: [{contentId: <content DTO>}]` plus `nextCursor`; library responses retain `contents`. Library/search page metadata contains `starredIds` for the returned items, keeping icons accurate when the full star collection is not loaded.

Search uses `GET /content/search?q=...` with optional `limit`, `type`, `intent`, `color` and `starred=true`; `/content/search/:querySearch` remains supported. **Search returns one ranked page of at most 50 items**: a relevance order has no stable cursor, so `nextCursor` is always `null`, and a request that still carries an old cursor gets an empty page. Narrow the query or add a filter to reach more items. The response keeps `searchResults`, `nextCursor` and `starredIds`, and adds:

- `mode`: `hybrid` when matches by meaning were included, `lexical` when only words were used (no embeddings yet, or the provider is unavailable).
- `matchReasons` on each result: any of `title`, `tag`, `why`, `notes`, `description`, `site`, `link`, `words` (a text match that cannot be traced to one field) and `meaning`.

Word matching uses whole, stemmed words. If that finds nothing, search falls back to literal, case-insensitive substrings, which covers partial words and links. Filters apply before ranking, and only the caller's content is searched. Public-board response shapes remain unchanged.

Paging is a keyset traversal, not a snapshot: concurrent insertion, deletion or starring can change subsequent pages. For an unchanged collection, the timestamp/ID tie-breaker prevents duplicates and omissions. The frontend debounces searches by 300 ms, cancels obsolete requests, and supports both scroll loading and a Load more button. Cache patches, invalidation and optimistic rollback operate across all loaded pages and filter variants.

Release verification should check migration status, unique indexes, existing share links, star/unstar, page continuation and query plans. Automated tests use isolated in-memory MongoDB, including unhinted `explain()` checks for Library/public-board `IXSCAN`, migration cleanup/rollback, duplicate-hash refusal, slug generation and cursor traversal. A production backup/restore and real-data rehearsal remain operator release prerequisites; they were not performed by this task.

References: [Mongoose autoIndex](https://mongoosejs.com/docs/guide.html#autoIndex), [TanStack infinite queries](https://tanstack.com/query/latest/docs/framework/react/guides/infinite-queries).

## Local validation — 2026-12-18, initial M3 data changes

Both repositories are on `dev/m3-data`, created from `dev/m2-contracts`. Full CI commands passed locally: backend `npm ci`, `npm run typecheck`, `npm test` (**139 tests in 22 files**), `npm run build`; frontend `npm ci`, `npm run typecheck`, `npm run lint` (zero errors/warnings), `npm test` (**129 tests in 18 files**), `npm run build`. The CLI was additionally typechecked with `npx tsc --noEmit --module nodenext --target esnext --strict --skipLibCheck scripts/migrate.ts`. After refining dry-run index counts, all seven migration integration tests passed again. Regression tests were run red before implementing the runner, migrations, pagination and scroll/search changes; obsolete frontend mocks and validation-time type errors were corrected before the final green runs.

Backend integration tests used local in-memory MongoDB only; CLI confirmation and production-connection tests mocked database access. No real migration, backup, restore, live server, or real database connection was run. No existing process was stopped and no `.env` value was changed. The production backup/restore rehearsal remains a deployment prerequisite. Frontend build emitted a timing diagnostic for the Tailwind plugin, but completed successfully without a chunk-size warning.

The subsequent migration 004, upload lifecycle, logging, health and export validation is recorded in [OPERATIONS.md](OPERATIONS.md#local-validation--2026-12-18).

## Tagline exposure validation — 2026-12-18

On `fix/share-phrase-exposure`, created from `main` at `4611a33`, the SignupPage request-body regression passed before any application changes: distinct username, password and tagline inputs were already bound correctly. No signup state-binding bug was found. Backend regressions did reproduce acceptance of password-matching taglines, missing normalization and missing length enforcement; those cases now pass. The UI now identifies the optional field as public, separates it from signup credentials, and uses an accessible touch/keyboard popover. The dashboard had no tagline editor, so its existing sharing controls received the same explanation; editing remains in Settings.

Full local CI passed in byte-checked source copies under the workspace's ignored `.cache/tagline-ci-bgtdbM`, without local `.env` files: backend `npm ci`, `npm run typecheck`, `npm test` (**184 tests in 30 files**), `npm run build`; frontend `npm ci`, `npm run typecheck`, `npm run lint` (**zero errors/warnings**), `npm test` (**150 tests in 24 files**), `npm run build` with a dummy `VITE_API_URL`. All 258 backend/frontend source/config/test files matched the working tree after verification. Both clean installs reported zero vulnerabilities. Existing dev processes were untouched.

Tests cover migration 005 dry-run counts/no writes, selective and idempotent cleanup, rollback without credential restoration, concurrent profile changes, legacy whitespace and invalid/absent hashes. UI tests cover signup payload separation, field guidance, optional clearing, password-match errors, empty public taglines, popover click/keyboard/outside dismissal, nested Settings focus return and axe checks (jsdom color contrast excluded). The Popover version is pinned to share the existing Dialog's focus/dismissal primitives, avoiding a nested-popover regression reproduced during testing.

Only in-memory MongoDB and test servers were used, including the existing compiled production-entry smoke test. No real database was accessed, no local environment file was changed, migration 005 was **not** applied to real data, and nothing was pushed. An operator must apply 005 during release to clear existing unsafe taglines.
