import { env } from "./env.js";
import { createEmbeddingClient } from "../integrations/llm.js";

export const embeddings = createEmbeddingClient({ apiKey: env.GEMINI_API_KEY, model: env.EMBEDDING_MODEL, dims: env.EMBEDDING_DIMS });
