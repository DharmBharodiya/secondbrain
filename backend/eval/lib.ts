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
// "Dev" is the set settings may be chosen on. Holdout is scored once, after they are fixed.
export const queries: EvalQuery[] = readJson("queries.json");
export const holdoutQueries: EvalQuery[] = readJson("queries.holdout.json");

interface Text { id: string; text: string }
// The same text the application embeds, so the evaluation measures what ships.
export const itemTexts: Text[] = items.map(item => ({ id: item.id, text: documentText({ ...item, tagTitles: item.tags }) }));
const toText = ({ id, query }: EvalQuery): Text => ({ id, text: query.toLowerCase() });
const devTexts = queries.map(toText), holdoutTexts = holdoutQueries.map(toText);
export const queryTexts = [...devTexts, ...holdoutTexts];

export const model = process.env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
export const dims = Number(process.env.EMBEDDING_DIMS || DEFAULT_EMBEDDING_DIMS);
if (!/^[\w.-]+$/.test(model) || !Number.isInteger(dims)) throw new Error("Invalid EMBEDDING_MODEL or EMBEDDING_DIMS");
export const vectorsName = `eval/fixtures/vectors.${model}.json`;
const vectorsPath = evalPath(`fixtures/vectors.${model}.json`);

type Encoded = Record<string, string>;
// Each vector is stored with a hash of its text, so only new or changed texts need embedding.
export interface VectorFile { model: string; dims: number; textHashes: Encoded; items: Encoded; queries: Encoded }
export const hashText = (text: string) => createHash("sha256").update(text).digest("hex").slice(0, 16);
export const missingTexts = (texts: Text[], file: VectorFile | null) => texts.filter(({ id, text }) => file?.textHashes[id] !== hashText(text));

export function readVectorFile(): VectorFile | null {
  if (!existsSync(vectorsPath)) return null;
  const file: VectorFile = JSON.parse(readFileSync(vectorsPath, "utf8"));
  if (file.model !== model || file.dims !== dims) throw new Error(`${vectorsName} was made for ${file.model} with ${file.dims} dimensions, not ${model} with ${dims}. Delete it to embed everything again.`);
  return file;
}
// Adds new vectors to the stored ones and drops any whose item or query no longer exists.
export function mergeVectors(file: VectorFile | null, added: Map<string, Float32Array>): VectorFile {
  const encode = (texts: Text[], stored: Encoded | undefined) => Object.fromEntries(texts.map(({ id }) => {
    const vector = added.get(id);
    return [id, vector ? encodeVector(vector).toString("base64") : stored![id]!];
  }));
  return {
    model, dims, textHashes: Object.fromEntries([...itemTexts, ...queryTexts].map(({ id, text }) => [id, hashText(text)])),
    items: encode(itemTexts, file?.items), queries: encode(queryTexts, file?.queries),
  };
}
export const saveVectorFile = (file: VectorFile) => writeFileSync(vectorsPath, JSON.stringify(file, null, 1) + "\n");

export interface EvalVectors { items: Map<string, Float32Array>; queries: Map<string, Float32Array>; hasHoldout: boolean }
export function loadVectors(): EvalVectors | null {
  const file = readVectorFile();
  if (!file) return null;
  if (missingTexts([...itemTexts, ...devTexts], file).length) throw new Error(`${vectorsName} does not match the current items, queries or document text. Run npm run eval:embed again.`);
  const decode = (rows: Encoded) => new Map(Object.entries(rows).map(([id, value]) => [id, decodeVector(Buffer.from(value, "base64"))]));
  return { items: decode(file.items), queries: decode(file.queries), hasHoldout: !missingTexts(holdoutTexts, file).length };
}
