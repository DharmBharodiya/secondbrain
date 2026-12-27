import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DEFAULT_EMBEDDING_DIMS, DEFAULT_EMBEDDING_MODEL } from "../src/config/embeddingDefaults.js";
import { documentText } from "../src/modules/search/documentText.js";
import { decodeVector, encodeVector } from "../src/modules/search/vectors.js";

export interface EvalItem {
  id: string; type: string; title: string; notes?: string; link?: string; intent: string | null; why?: string; tags: string[];
  meta?: { title?: string; description?: string; siteName?: string }; createdAt: string;
}
export const categories = ["exact", "paraphrase", "vague"] as const;
export interface EvalQuery { id: string; category: typeof categories[number]; query: string; expected: string[] }

export const evalPath = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const readJson = (path: string) => JSON.parse(readFileSync(evalPath(path), "utf8"));
export const items: EvalItem[] = readJson("fixtures/items.json");
export const queries: EvalQuery[] = readJson("queries.json");

// The same text the application embeds, so the evaluation measures what ships.
export const itemTexts = items.map(item => documentText({ ...item, tagTitles: item.tags }));
export const queryTexts = queries.map(query => query.query.toLowerCase());

export const model = process.env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
export const dims = Number(process.env.EMBEDDING_DIMS || DEFAULT_EMBEDDING_DIMS);
if (!/^[\w.-]+$/.test(model) || !Number.isInteger(dims)) throw new Error("Invalid EMBEDDING_MODEL or EMBEDDING_DIMS");
export const vectorsName = `eval/fixtures/vectors.${model}.json`;
const vectorsPath = evalPath(`fixtures/vectors.${model}.json`);
const textHash = createHash("sha256").update(JSON.stringify([itemTexts, queryTexts])).digest("hex");

export interface EvalVectors { items: Map<string, Float32Array>; queries: Map<string, Float32Array> }
export function saveVectors(itemVectors: Float32Array[], queryVectors: Float32Array[]) {
  const encode = (rows: { id: string }[], vectors: Float32Array[]) => Object.fromEntries(rows.map((row, index) => [row.id, encodeVector(vectors[index]!).toString("base64")]));
  writeFileSync(vectorsPath, JSON.stringify({ model, dims, textHash, items: encode(items, itemVectors), queries: encode(queries, queryVectors) }, null, 1) + "\n");
}
export function loadVectors(): EvalVectors | null {
  if (!existsSync(vectorsPath)) return null;
  const file = JSON.parse(readFileSync(vectorsPath, "utf8"));
  if (file.model !== model || file.dims !== dims) throw new Error(`${vectorsName} was made for ${file.model} with ${file.dims} dimensions, not ${model} with ${dims}.`);
  if (file.textHash !== textHash) throw new Error(`${vectorsName} does not match the current items, queries or document text. Run npm run eval:embed again.`);
  const decode = (rows: Record<string, string>) => new Map(Object.entries(rows).map(([id, value]) => [id, decodeVector(Buffer.from(value, "base64"))]));
  return { items: decode(file.items), queries: decode(file.queries) };
}
