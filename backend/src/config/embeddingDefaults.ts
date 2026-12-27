// https://ai.google.dev/gemini-api/docs/embeddings, checked 2026-12-27: gemini-embedding-2 is the
// current model. It returns 3072 dimensions unless told otherwise; 768 is the smallest recommended size.
export const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-2";
export const DEFAULT_EMBEDDING_DIMS = 768;
// Cosine similarity below this is not a match. A cautious starting point: npm run eval:search reports
// how scores are distributed for the current model, which is what this should be set from.
export const DEFAULT_MIN_SIMILARITY = 0.5;
