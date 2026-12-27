// Calls the real Gemini API. Sends only the synthetic fixtures and queries, and never opens a database.
import dotenv from "dotenv";
import { createEmbeddingClient, EmbeddingError, type EmbeddingTask } from "../../src/integrations/llm.js";

dotenv.config({ quiet: true });
const { dims, itemTexts, model, queryTexts, saveVectors, vectorsName } = await import("../lib.js");
const client = createEmbeddingClient({ apiKey: process.env.GEMINI_API_KEY, model, dims });
const batch = 20;

async function embedAll(label: string, texts: string[], taskType: EmbeddingTask) {
  const vectors: Float32Array[] = [];
  for (let waits = 0; vectors.length < texts.length;) {
    try {
      vectors.push(...await client.embed(texts.slice(vectors.length, vectors.length + batch), { taskType }));
      console.log(`${label}: ${vectors.length}/${texts.length}`);
    } catch (error) {
      if (!(error instanceof EmbeddingError) || error.reason !== "rate_limited" || ++waits > 5) throw error;
      console.log("Rate limited; waiting 60 seconds.");
      await new Promise(done => setTimeout(done, 60000));
    }
  }
  return vectors;
}
try {
  console.log(`Embedding with ${model}, ${dims} dimensions.`);
  // Nothing is written unless every request succeeds.
  saveVectors(await embedAll("Items", itemTexts, "document"), await embedAll("Queries", queryTexts, "query"));
  console.log(`Wrote backend/${vectorsName}. Next: npm run eval:search`);
} catch (error) {
  console.error(error instanceof EmbeddingError ? `${error.message}${error.reason === "missing_key" ? " (set GEMINI_API_KEY)" : ""}` : "Embedding the fixtures failed.");
  process.exitCode = 1;
}
