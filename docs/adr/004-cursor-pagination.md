# 004: Cursor pagination with a deterministic tie-breaker

Status: records the current implementation. Recorded 2026-12-18.

## Context and decision

Library, stars and search return bounded pages instead of full collections. Sort content by `createdAt` descending, then `_id` descending. Return `nextCursor` for continuation, using a versioned base64url encoding of that pair. Validate cursors and limits; default to 50 items with a maximum of 100. Clients treat the cursor as opaque, and authorization remains enforced by the query's owner scope.

The next-page predicate selects older timestamps or smaller IDs at the same timestamp. The library index matches owner and sort fields. Tests verify no duplicates or omissions for an unchanged collection, including identical timestamps; separate `explain()` tests verify library and public-board index scans.

## Consequences

Clients advance with `nextCursor`, not page-number offsets. Traversal is not a snapshot: concurrent edits, inserts, deletes or star changes can alter later pages. Dashboard search runs on the server because loaded pages are only part of the collection. The frontend uses infinite queries, a 300ms search debounce, scroll loading and a Load more fallback.

Evidence: [cursor implementation](../../backend/src/utils/pagination.ts), [query/index migration](../../backend/src/migrations/003-indexes.ts), [pagination tests](../../backend/test/pagination.test.ts), [query-plan tests](../../backend/test/indexes.test.ts), [frontend queries](../../frontend/src/hooks/useContentQueries.ts), [dashboard](../../frontend/src/pages/Dashboard.tsx), [scroll-loading tests](../../frontend/test/pagination.test.ts), [API contract](../MIGRATIONS.md).
