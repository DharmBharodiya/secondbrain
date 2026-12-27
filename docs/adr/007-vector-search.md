# 007: Brute-force vector search

## Context

Roadmap section 6.3 calls for hybrid search. Finding an item by meaning needs nearest-neighbour search over embeddings, always limited to one user. Personal archives hold hundreds to a few thousand items.

## Decision

Store one float32 vector per item in the `embeddings` collection and compare the query with **every vector its owner has**, in the API process. [`BruteForceVectorIndex`](../../backend/src/modules/search/vectorIndex.ts) sits behind a `VectorIndex` interface (`hasVectors`, `search`, `invalidate`), so another engine can replace it without touching ranking or the API.

- Vectors have 768 dimensions, the smallest size Google recommends for `gemini-embedding-2` ([docs](https://ai.google.dev/gemini-api/docs/embeddings), checked 2026-12-27; the default is 3072). That is 3 KB per item, about 15 MB for 5,000 items.
- Each user's vectors stay in memory after first use: least recently used out first, 64 MB in total, cleared when that user's embeddings change.
- Word and vector results are combined with weighted Reciprocal Rank Fusion (k = 60), which needs ranks rather than comparable scores. Word matches count a quarter as much as vector matches (`SEARCH_LEXICAL_WEIGHT`), because with equal weights one shared word outranked the best vector result ([evidence](../SEARCH_EVAL.md)). When the vector stage cannot run, words count in full.

## Alternatives

| Option | For | Against |
| --- | --- | --- |
| **Brute force (chosen)** | Exact results, no new service, runs in tests and CI with in-memory MongoDB, owner isolation is one query filter | Cost grows with archive size; uses API memory |
| Atlas Vector Search | Approximate index, filters inside MongoDB, no vectors in API memory | Atlas only, so not testable with in-memory MongoDB; index managed outside migrations; eventually consistent |
| Dedicated vector database | Built for millions of vectors | Another service, credential and failure mode; data copied outside MongoDB, so deletion must reach two places |

## Consequences

- Search reads all of a user's vectors after a restart or a change. Reconsider when typical archives pass roughly 10,000 items, or when cache memory matters on the host. Atlas is the next step, since production already uses it.
- The cache is per process. With several API instances, another instance's changes can take up to five minutes to appear in vector results. Deleted items never appear, because results are read back from `contents`.
- Vectors from different models cannot be compared. Search ignores vectors whose model or dimensions differ from the current settings, so changing either means re-embedding ([how](../MIGRATIONS.md)). Until that finishes, not every item can be found by meaning.
- Search never depends on the provider: without a query embedding it answers from words and reports `mode: "lexical"`.
- `SEARCH_MIN_SIMILARITY` depends on the model. [SEARCH_EVAL.md](../SEARCH_EVAL.md) reports the score distribution to set it from.
