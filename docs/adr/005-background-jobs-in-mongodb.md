# 005: Background jobs in MongoDB

## Context

Roadmap sections 6.2/8.6 require durable enrichment before later capture/intent work. This task adds no intent UI and introduces no Redis service.

## Decision

Use a MongoDB `jobs` collection and an API-process worker, controlled by `WORKER_ENABLED` (default true; false in tests). Atomic claims grant renewable 60-second leases. Claim IDs fence stale acknowledgements. Errors increment attempts and reschedule with exponential backoff plus jitter; five failed attempts produce `failed`. Graceful shutdown stops claims and waits up to ten seconds for active work.

Migration **006-jobs** supplies due-time/lease indexes, an active-job dedupe key (unique/sparse), and a seven-day TTL restricted to completed jobs. Terminal jobs release their key. Failed records remain for inspection. Enrichment checks the original link before writing and reconciles pending edits after dedupe releases; user title/notes stay untouched.

## Alternatives

BullMQ/Redis adds infrastructure; in-process callbacks alone lose work on restart and have no durable retry history. Neither is used here.

## Consequences

Delivery is **at least once**: a process stall can outlive its lease, so handlers must be idempotent. Apply 006 before enabling production workers; disable/drain workers before rolling indexes back. Rollback retains documents. Migration **008-enrichment-backfill** enqueues existing linked items once, three seconds apart. There is no generic job-replay UI/API; owners can explicitly refresh an individual linked item's preview.

Content creation and enqueue are separate writes, not a transactional outbox. The `sweep-enrichment` job now recovers the crash gap: every ten minutes it selects up to 100 pending items older than five minutes without an active enrichment job. A lookup excludes already queued/running items before applying the limit, so they do not starve other orphans. It schedules its successor before acknowledgement using a ten-minute-slot dedupe key; API worker startup also seeds the chain. Legacy pending records use `updatedAt` when no `requestedAt` exists. Scheduling failures that explicitly mark content failed remain visible to the owner through Refresh preview.

Enrichment is polite to external sites. Each API process makes at most one request at a time per hostname, checked on every redirect hop; a job for a busy host is rescheduled without using an attempt. HTTP 429 and 503 reschedule the job after the site's `Retry-After` (30 seconds to 24 hours, default five minutes), count toward its five attempts, and start a cooldown that also defers other jobs for that host. An owner's refresh or link edit brings a later-scheduled job forward, but cannot bypass a cooldown.

**Limit:** the per-host fetch limit and cooldowns are held in memory, per API process. A restart clears them, and two instances could each fetch from the same host at once. This suits the current single-instance deployment; running multiple instances would need a shared lock, such as a MongoDB lease per hostname.

Evidence: [queue](../../backend/src/jobs/queue.ts), [migration](../../backend/src/migrations/006-jobs.ts), [worker tests](../../backend/test/jobs.test.ts), [enrichment/race tests](../../backend/test/enrichment.test.ts), [politeness tests](../../backend/test/politeness.test.ts), [startup tests](../../backend/test/startup.test.ts), [runbook](../MIGRATIONS.md).
