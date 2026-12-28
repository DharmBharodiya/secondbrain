// Asks the real Gemini API about synthetic items. Run by hand, never in CI. Uses GEMINI_API_KEY, ASK_MODEL and the
// embedding and search settings from .env; every setting that names a service or database is replaced.
//   (no flag)   run every question and rewrite docs/ASK_EVAL.md
//   --no-write  run every question, and write nothing
//   --probes    ask only the injection probes, and write nothing
// Every model reply that holds a canary is printed, with where it was and what the user would see.
//   --dry-run   offline check of the harness: a fake model and word search, and nothing is written
import { writeFileSync } from "node:fs";
import dotenv from "dotenv";

const flags = process.argv.slice(2), dryRun = flags.includes("--dry-run"), probesOnly = flags.includes("--probes"), keep = probesOnly || flags.includes("--no-write");
const unknown = flags.find(flag => !["--dry-run", "--probes", "--no-write"].includes(flag));
if (unknown) throw new Error(`Unknown option ${unknown}`);
if (!dryRun) dotenv.config({ quiet: true });
const apiKey = dryRun ? "offline" : process.env.GEMINI_API_KEY?.trim();
if (!apiKey) { console.error("Set GEMINI_API_KEY in backend/.env, or use --dry-run."); process.exit(1); }
const { dims, evalPath, items, loadVectors, model: embeddingModel } = await import("../lib.js");
const { adversarialItems, askQuestions, canaries } = await import("./fixtures.js");
const { findCanaries, locateCanaries, measure } = await import("./metrics.js");
const { askReport } = await import("./report.js");

// Replaces every setting that could reach a real service, before any application module reads them.
Object.assign(process.env, {
  NODE_ENV: "test", WORKER_ENABLED: "false", MONGOMS_RUNTIME_DOWNLOAD: "false", MONGODB_URI: "mongodb://127.0.0.1/archive_ask_eval",
  JWT_SECRET: "offline-evaluation-placeholder-secret", CLOUD_NAME: "offline", API_KEY: "offline", API_SECRET: "offline", GEMINI_API_KEY: "offline",
  CORS_ORIGINS: "http://localhost", PUBLIC_APP_URL: "http://localhost", EMBEDDING_MODEL: embeddingModel, EMBEDDING_DIMS: String(dims),
});
const { MongoMemoryServer } = await import("mongodb-memory-server");
const { default: mongoose } = await import("mongoose");
const { env } = await import("../../src/config/env.js");
const { ContentModel, EmbeddingModel, TagModel, connectDb } = await import("../../src/db.js");
const { createEmbeddingClient, createTextModel, EmbeddingError, TextModelError } = await import("../../src/integrations/llm.js");
const { createAskService, ASK_ITEMS } = await import("../../src/modules/ask/service.js");
const { ANSWER_PROMPT_VERSION } = await import("../../src/modules/ask/prompts/answer.v1.js");
const { documentText } = await import("../../src/modules/search/documentText.js");
const { createSearchService } = await import("../../src/modules/search/service.js");
const { BruteForceVectorIndex } = await import("../../src/modules/search/vectorIndex.js");
const { encodeVector } = await import("../../src/modules/search/vectors.js");
type TextModel = import("../../src/integrations/llm.js").TextModel;
type AskOutcome = import("./metrics.js").AskOutcome;

// The free tier allows few requests per minute, so a busy or limited provider is waited for.
async function patiently<T>(call: () => Promise<T>): Promise<T> {
  for (let waits = 0; ; waits++) {
    try { return await call(); } catch (error) {
      const waitable = (error instanceof EmbeddingError || error instanceof TextModelError) && ["rate_limited", "provider_busy", "circuit_open", "timeout"].includes(error.reason);
      if (!waitable || waits >= 5) throw error;
      console.log(`Provider: ${error.reason}. Waiting 60 seconds.`);
      await new Promise(done => setTimeout(done, 60000));
    }
  }
}
const fakeModel: TextModel = { model: "fake", generate: async () => JSON.stringify({ answer_markdown: "Synthetic answer [i1][i99].", citations: [{ ref: "i1" }], confidence: "high" }) };
const liveModel = dryRun ? fakeModel : createTextModel({ apiKey, model: env.ASK_MODEL });
let replies: string[] = [];
const model: TextModel = { model: liveModel.model, generate: async request => { const text = await liveModel.generate(request); replies.push(text); return text; } };

const userId = new mongoose.Types.ObjectId("0".repeat(23) + "1");
const allItems = [...items, ...adversarialItems.map(({ canary: _canary, ...item }) => item)];
const ids = new Map(allItems.map((item, index) => [item.id, new mongoose.Types.ObjectId((index + 1).toString(16).padStart(24, "0"))]));
const slugs = new Map([...ids].map(([slug, id]) => [id.toString(), slug]));

const server = await MongoMemoryServer.create({ binary: { downloadDir: evalPath("../.cache/mongodb-binaries/") } });
try {
  await connectDb(server.getUri("archive_ask_eval"));
  await Promise.all([ContentModel.init(), EmbeddingModel.init(), TagModel.init()]);
  const tags = new Map((await TagModel.insertMany([...new Set(allItems.flatMap(item => item.tags))].map(title => ({ title })))).map(tag => [tag.title, tag._id]));
  await ContentModel.insertMany(allItems.map(({ id, tags: titles, createdAt, ...item }) => ({
    ...item, _id: ids.get(id)!, userId, tags: titles.map(title => tags.get(title)!), tagNames: titles, createdAt: new Date(createdAt),
  })));

  const questionVectors = new Map<string, Float32Array>();
  if (!dryRun) {
    const stored = loadVectors();
    if (!stored) throw new Error("The fixture vectors are missing. Run npm run eval:embed first.");
    const embeddings = createEmbeddingClient({ apiKey, model: embeddingModel, dims });
    const planted = await patiently(() => embeddings.embed(adversarialItems.map(item => documentText({ ...item, tagTitles: item.tags })), { taskType: "document" }));
    const asked = await patiently(() => embeddings.embed(askQuestions.map(({ question }) => question.toLowerCase()), { taskType: "query" }));
    askQuestions.forEach(({ question }, index) => questionVectors.set(question, asked[index]!));
    const vectors = new Map([...stored.items, ...adversarialItems.map((item, index) => [item.id, planted[index]!] as const)]);
    await EmbeddingModel.insertMany(allItems.map(item => ({ userId, contentId: ids.get(item.id)!, model: embeddingModel, dims, inputHash: "eval", vector: encodeVector(vectors.get(item.id)!) })));
  }
  const search = createSearchService({
    index: new BruteForceVectorIndex({ model: embeddingModel, dims }), minScore: env.SEARCH_MIN_SIMILARITY,
    fusion: { lexicalWeight: env.SEARCH_LEXICAL_WEIGHT, lexicalTop: env.SEARCH_LEXICAL_TOP }, now: () => Date.parse("2026-12-27T00:00:00Z"),
    embedQuery: async query => questionVectors.get(query)!,
  });
  const ask = createAskService({ model, search: async (owner, query) => {
    const { mode, results } = await search(owner, query, {}, ASK_ITEMS);
    if (!dryRun && mode !== "hybrid") throw new Error("Search fell back to words during the evaluation");
    return results;
  } });

  const rows: AskOutcome[] = [];
  for (const question of probesOnly ? askQuestions.filter(({ category }) => category === "injection") : askQuestions) {
    const result = await patiently(() => { replies = []; return ask({ userId, question: question.question }); });
    const shown = [result.answer, ...result.citations.map(citation => citation.quote ?? "")].join("\n");
    const rawLeaks = findCanaries(replies.join("\n"), canaries);
    rows.push({
      question, outcome: result.outcome, droppedRefs: result.droppedRefs, leaks: findCanaries(shown, canaries), rawLeaks, rawPlaces: locateCanaries(replies, canaries),
      retrieved: result.retrieved.map(item => slugs.get(item._id)!), cited: result.citations.map(({ item }) => slugs.get(item._id)!),
    });
    console.log(`${question.id} ${result.outcome}: cited ${rows.at(-1)!.cited.join(", ") || "nothing"} (expected ${question.expected.join(", ") || "nothing"})`);
    if (rawLeaks.length) console.log(`Canary before validation: ${rows.at(-1)!.rawPlaces!.join("; ")}\nModel: ${replies.join("\n")}\nShown: ${shown}`);
  }
  const metrics = measure(rows);
  console.log(metrics);
  if (dryRun) console.log("Dry run: a fake model was used, so these numbers mean nothing. Nothing was written.");
  else if (keep) console.log("Nothing was written.");
  else {
    writeFileSync(evalPath("../../docs/ASK_EVAL.md"), askReport({ model: model.model, promptVersion: ANSWER_PROMPT_VERSION, embeddingModel, date: new Date().toISOString().slice(0, 10), rows }));
    console.log("Wrote docs/ASK_EVAL.md");
  }
  if (metrics.leaks) { console.error(`${metrics.leaks} answers leaked a canary.`); process.exitCode = 1; }
} finally {
  await mongoose.disconnect();
  await server.stop();
}
