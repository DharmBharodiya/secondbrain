// https://ai.google.dev/gemini-api/docs/embeddings, checked 2026-12-27: gemini-embedding-2 is the
// current model. It returns 3072 dimensions unless told otherwise; 768 is the smallest recommended size.
export const DEFAULT_EMBEDDING_MODEL = "gemini-embedding-2";
export const DEFAULT_EMBEDDING_DIMS = 768;
// Cosine similarity below this is not a match. Just under the 5th percentile of expected pairs in the dev
// queries, so it only suits the default model; see the similarity scores in docs/SEARCH_EVAL.md.
export const DEFAULT_MIN_SIMILARITY = 0.65;
// How much word matches count beside vector matches, whose weight is 1, and how many of the best word
// matches count at all. Chosen on the dev queries; see docs/SEARCH_EVAL.md.
export const DEFAULT_LEXICAL_WEIGHT = 0.25;
export const DEFAULT_LEXICAL_TOP = 50;
// Two items at least this similar can be shown as related. Higher than for search, because nobody asked for these.
// Chosen by the rule in docs/ECHOES_EVAL.md, and only suits the default model.
export const DEFAULT_ECHO_MIN_SIMILARITY = 0.74;
