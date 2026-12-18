# 003: Explicit, guarded migration runner

Status: records the current implementation. Recorded 2026-12-18.

## Context and decision

Existing data needs cleanup and indexes independently of application startup. The roadmap suggested migrate-mongo; the implemented solution is a small custom runner with an ordered registry and a `plan`/`up`/`down` interface. Applied IDs and timestamps live in the `migrations` collection. Production disables Mongoose automatic indexing.

The CLI prints the database name without its URI and requires an exact `--confirm-db` match before connecting for writes. Dry runs connect for reads, report plans and write nothing. Pending plans are checked before applying migrations; duplicate board hashes block the run. A temporary `__lock` record prevents concurrent writers. `down` handles the latest applied migration only.

## Consequences

Operators must back up, review a dry run and apply migrations during release. Operations are not wrapped in one transaction: interrupted runs can require inspection and retry, and stale locks need manual review. Rollback is migration-specific; migration 005 intentionally never restores a password exposed as a tagline, and creates no plaintext backup.

Evidence: [CLI](../../backend/scripts/migrate.ts), [runner](../../backend/src/migrations/runner.ts), [registry](../../backend/src/migrations/index.ts), [confirmation tests](../../backend/test/migrationSafety.test.ts), [dry-run/rollback tests](../../backend/test/migrations.test.ts), [runbook](../MIGRATIONS.md).
