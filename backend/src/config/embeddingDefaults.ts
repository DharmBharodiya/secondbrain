// https://ai.google.dev/gemini-api/docs/embeddings, checked 2026-12-27: gemini-embedding-2 is the
// current model. It returns 3072 dimensions unless told otherwise; 768 is the smallest recommended size.
export const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-2";
export const DEFAULT_EMBEDDING_DIMS = 768;
// Cosine similarity below this is not a match. A cautious starting point: npm run eval:search reports
// how scores are distributed for the current model, which is what this should be set from.
export const DEFAULT_MIN_SIMILARITY = 0.5;
// How much word matches count beside vector matches, whose weight is 1, and how many of the best word
// matches count at all. Chosen on the dev queries; see docs/SEARCH_EVAL.md.
export const DEFAULT_LEXICAL_WEIGHT = 0.25;
export const DEFAULT_LEXICAL_TOP = 50;
