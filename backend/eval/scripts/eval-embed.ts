// Calls the real Gemini API for texts that have no stored vector yet. Sends only the synthetic fixtures and queries, and never opens a database.
import dotenv from "dotenv";
import { createEmbeddingClient, EmbeddingError, type EmbeddingTask } from "../../src/integrations/llm.js";

dotenv.config({ quiet: true });
const { dims, itemTexts, mergeVectors, missingTexts, model, queryTexts, readVectorFile, saveVectorFile, vectorsName } = await import("../lib.js");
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
  const stored = readVectorFile();
  const added = new Map<string, Float32Array>();
  for (const [label, texts, taskType] of [["Items", itemTexts, "document"], ["Queries", queryTexts, "query"]] as const) {
    const missing = missingTexts(texts, stored);
    console.log(`${label}: ${missing.length} to embed, ${texts.length - missing.length} already stored.`);
    const vectors = await embedAll(label, missing.map(({ text }) => text), taskType);
    missing.forEach(({ id }, index) => added.set(id, vectors[index]!));
  }
  // Nothing is written unless every request succeeds.
  if (added.size) saveVectorFile(mergeVectors(stored, added));
  console.log(added.size ? `Wrote backend/${vectorsName}.` : "Nothing to do.");
} catch (error) {
  console.error(error instanceof EmbeddingError ? `${error.message}${error.reason === "missing_key" ? " (set GEMINI_API_KEY)" : ""}` : `Embedding the fixtures failed: ${error instanceof Error ? error.message : "unknown error"}`);
  process.exitCode = 1;
}
