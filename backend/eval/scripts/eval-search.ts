// Fully offline: cached vectors, an in-memory MongoDB and placeholder settings. Never loads .env.
//   (no flag)          run, rewrite docs/SEARCH_EVAL.md, and record a baseline if there is none
//   --update-baseline  the same, replacing the baseline
//   --check            compare with the baseline only; used by CI
//   --holdout          also score the held-out queries. Do this once, after all settings are final:
//                      the scores go to eval/holdout.json, and this flag is refused while that file exists
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Types } from "mongoose";
import { categories, dims, evalPath, holdoutQueries, items, loadVectors, model, queries, vectorsName, type EvalQuery } from "../lib.js";
import { average, metricNames, regressions, score, type Scores } from "../metrics.js";

const flags = process.argv.slice(2);
const unknown = flags.find(flag => !["--check", "--update-baseline", "--holdout"].includes(flag));
if (unknown) throw new Error(`Unknown option ${unknown}`);
const check = flags.includes("--check"), scoreHoldout = flags.includes("--holdout");
if (check && scoreHoldout) throw new Error("--check never scores the held-out queries.");
const margin = 0.02;
const baselinePath = evalPath("baseline.json");
interface Baseline { model: string; dims: number; hybrid: Scores }
const baseline: Baseline | null = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : null;
const vectors = loadVectors();
if (check && !vectors) {
  // Losing the vectors after a baseline exists must not quietly switch the check off.
  if (baseline) { console.error(`A baseline exists, but ${vectorsName} is missing.`); process.exit(1); }
  console.log(`Skipped: ${vectorsName} has not been created yet.`); process.exit(0);
}
type Method = "legacy" | "lexical" | "vector" | "hybrid";
type Summary = Record<string, Record<"overall" | typeof categories[number], Scores>>;
const holdoutPath = evalPath("holdout.json");
let holdout: { model: string; dims: number; scores: Summary } | null = existsSync(holdoutPath) ? JSON.parse(readFileSync(holdoutPath, "utf8")) : null;
if (scoreHoldout && holdout) { console.error("The held-out queries have already been scored. Scoring them again after a change would make them a second dev set."); process.exit(1); }
if (scoreHoldout && !vectors?.hasHoldout) { console.error("The held-out queries have no vectors. Run npm run eval:embed first."); process.exit(1); }
if (check && !baseline) { console.error("Vectors exist without a baseline. Run npm run eval:search and commit eval/baseline.json."); process.exit(1); }

Object.assign(process.env, {
  NODE_ENV: "test", WORKER_ENABLED: "false", MONGOMS_RUNTIME_DOWNLOAD: "false", MONGODB_URI: "mongodb://127.0.0.1/archive_eval",
  JWT_SECRET: "offline-evaluation-placeholder-secret", CLOUD_NAME: "offline", API_KEY: "offline", API_SECRET: "offline", GEMINI_API_KEY: "offline",
  CORS_ORIGINS: "http://localhost", PUBLIC_APP_URL: "http://localhost", EMBEDDING_MODEL: model, EMBEDDING_DIMS: String(dims),
});
const { MongoMemoryServer } = await import("mongodb-memory-server");
const { default: mongoose } = await import("mongoose");
const { env } = await import("../../src/config/env.js");
const { ContentModel, EmbeddingModel, TagModel, connectDb } = await import("../../src/db.js");
const { lexicalSearch, substringFilter } = await import("../../src/modules/search/lexical.js");
const { createSearchService, SEARCH_LIMIT } = await import("../../src/modules/search/service.js");
const { BruteForceVectorIndex } = await import("../../src/modules/search/vectorIndex.js");
const { cosineSimilarity } = await import("../../src/modules/search/ranking.js");
const { encodeVector } = await import("../../src/modules/search/vectors.js");

const userId = new mongoose.Types.ObjectId("0".repeat(23) + "1");
const minScore = env.SEARCH_MIN_SIMILARITY;

type Ranked = Map<Method, Map<string, string[]>>;
async function createEvaluator() {
  await Promise.all([ContentModel.init(), EmbeddingModel.init(), TagModel.init()]);
  const names = [...new Set(items.flatMap(item => item.tags))];
  const tags = new Map((await TagModel.insertMany(names.map(title => ({ title })))).map(tag => [tag.title, tag._id]));
  // Fixed IDs keep tie-breaking the same on every run.
  const ids = new Map(items.map((item, index) => [item.id, new mongoose.Types.ObjectId((index + 1).toString(16).padStart(24, "0"))]));
  const slugs = new Map([...ids].map(([slug, id]) => [id.toString(), slug]));
  await ContentModel.insertMany(items.map(({ id, tags: titles, createdAt, ...item }) => ({
    ...item, _id: ids.get(id)!, userId, tags: titles.map(title => tags.get(title)!), tagNames: titles, createdAt: new Date(createdAt),
  })));
  if (vectors) await EmbeddingModel.insertMany(items.map(item => ({
    userId, contentId: ids.get(item.id)!, model, dims, inputHash: "eval", vector: encodeVector(vectors.items.get(item.id)!),
  })));

  const index = new BruteForceVectorIndex({ model, dims });
  const byText = new Map([...queries, ...holdoutQueries].map(query => [query.query, vectors?.queries.get(query.id)]));
  const hybrid = createSearchService({ index, minScore, embedQuery: async query => byText.get(query)!, now: () => Date.parse("2026-12-27T00:00:00Z") });
  const methods: [Method, (query: string) => Promise<string[]>][] = [
    // What GET /content/search did before hybrid search: substring matches, newest first.
    ["legacy", async query => (await ContentModel.find({ userId, ...await substringFilter(query) }).sort({ createdAt: -1, _id: -1 }).limit(SEARCH_LIMIT).select("_id").lean())
      .map((item: { _id: Types.ObjectId }) => item._id.toString())],
    ["lexical", query => lexicalSearch({ userId }, query, SEARCH_LIMIT)],
    ...(vectors ? [
      ["vector", async (query: string) => (await index.search(userId, byText.get(query)!, { limit: SEARCH_LIMIT, minScore })).map(match => match.contentId)],
      ["hybrid", async (query: string) => {
        const { mode, results } = await hybrid(userId, query);
        if (mode !== "hybrid") throw new Error("Hybrid search fell back to words during the evaluation");
        return results.map(item => item._id);
      }],
    ] as [Method, (query: string) => Promise<string[]>][] : []),
  ];
  return async (queries: EvalQuery[]): Promise<Ranked> => {
    const ranked: Ranked = new Map();
    for (const [name, run] of methods) {
      const lists = new Map<string, string[]>();
      for (const query of queries) lists.set(query.id, (await run(query.query)).map(id => slugs.get(id)!));
      ranked.set(name, lists);
    }
    return ranked;
  };
}

function summarize(ranked: Ranked, queries: EvalQuery[]): Summary {
  return Object.fromEntries([...ranked].map(([name, lists]) => [name, Object.fromEntries((["overall", ...categories] as const).map(group =>
    [group, average(queries.filter(query => group === "overall" || query.category === group).map(query => score(lists.get(query.id)!, query.expected)))])) as Summary[string]]));
}
const percent = (value: number) => (value * 100).toFixed(1) + "%";
function table(summary: Summary, group: keyof Summary[string] = "overall") {
  return ["| Method | Recall@5 | Recall@10 | MRR |", "| --- | ---: | ---: | ---: |", ...Object.entries(summary).map(([name, groups]) => {
    const result = groups[group];
    return `| ${name} | ${percent(result.recall5)} | ${percent(result.recall10)} | ${result.mrr.toFixed(3)} |`;
  })].join("\n");
}
const tables = (summary: Summary, queries: EvalQuery[]) => `### Overall (${queries.length} queries)

${table(summary)}
${categories.map(category => `
### ${category[0]!.toUpperCase() + category.slice(1)} (${queries.filter(query => query.category === category).length} queries)

${table(summary, category)}
`).join("")}`;
function similaritySection() {
  if (!vectors) return "";
  const relevant: number[] = [], other: number[] = [];
  for (const query of queries) for (const item of items) {
    (query.expected.includes(item.id) ? relevant : other).push(cosineSimilarity(vectors.queries.get(query.id)!, vectors.items.get(item.id)!));
  }
  const row = (label: string, values: number[]) => {
    values.sort((a, b) => a - b);
    return `| ${label} | ${[0.05, 0.25, 0.5, 0.75, 0.95].map(p => values[Math.floor(p * (values.length - 1))]!.toFixed(3)).join(" | ")} | ${percent(values.filter(value => value >= minScore).length / values.length)} |`;
  };
  return `
## Similarity scores (dev set)

Use this to set \`SEARCH_MIN_SIMILARITY\` (this run: ${minScore}). A good threshold keeps nearly all expected pairs and drops most others. Unlabelled pairs can still be loosely related.

| Query-item pairs | 5th pct | 25th | Median | 75th | 95th | At or above threshold |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
${row("Expected", relevant)}
${row("All others", other)}
`;
}
function report(ranked: Ranked, dev: Summary) {
  const best = ranked.get("hybrid");
  const missed = best && queries.filter(query => score(best.get(query.id)!, query.expected).recall10 === 0);
  return `# Search evaluation

Generated by \`npm run eval:search\` in \`backend/\`; edit the script, not this file.

${vectors ? `Embedding model: \`${model}\`, ${dims} dimensions.` : `**Vector and hybrid search have not been measured yet.** They need \`backend/${vectorsName}\`, which \`npm run eval:embed\` creates. Nothing here shows whether hybrid search is better.`}

## Held-out set

${holdout ? tables(holdout.scores, holdoutQueries) : "**Not scored yet.** These queries are scored once, after every setting is final.\n"}
## Dev set

Settings may be chosen on these queries, so these scores are optimistic.

${tables(dev, queries)}${similaritySection()}${missed ? `
## Dev queries hybrid search missed entirely in the top 10

${missed.map(query => `- ${query.category}: "${query.query}" (expected ${query.expected.join(", ")})`).join("\n") || "None."}
` : ""}
## Methodology

- **Data:** ${items.length} synthetic items across ten subjects, each saved by one user, in \`backend/eval/fixtures/items.json\`. No real user data.
- **Queries:** \`backend/eval/queries.json\` is the dev set, used to choose settings. \`backend/eval/queries.holdout.json\` is the held-out set: ${holdoutQueries.length} queries written and committed before any tuning, and scored once with \`eval:search -- --holdout\`. *Exact* queries share words with the item, *paraphrase* queries say the same thing differently, and *vague* queries describe a mood or idea.
- **No tuning:** items, queries and expected answers were written before any search method was run on them, and must not be changed to make a method win. Correct a label only if it is wrong whatever the results say.
- **Methods:** *legacy* is the previous substring search, newest first. *lexical* is the weighted text index with the substring fallback. *vector* is cosine similarity alone. *hybrid* is the search the API serves. All four return at most ${SEARCH_LIMIT} items, and run the application's own code.
- **Metrics:** Recall@k is the share of expected items in the first k results. MRR is the mean of 1/rank of the first expected item, or 0 if none is returned.
- **Reproducible:** cached vectors, in-memory MongoDB, fixed IDs and a fixed clock.
- **Regression check:** CI fails if overall hybrid dev Recall@5, Recall@10 or MRR falls more than ${margin} below \`backend/eval/baseline.json\`.

## Limits

Both sets are small: one query is worth ${(100 / queries.length).toFixed(1)} points overall on dev and ${(100 / holdoutQueries.length).toFixed(1)} on holdout, so small differences are noise. The items and queries share one author, and expected answers are not exhaustive. Some paraphrase queries still share an ordinary word with their item, which helps lexical search. Real archives are messier. The held-out queries were written by the same author after the dev results were known, though without running any search on them.
`;
}

const server = await MongoMemoryServer.create({ binary: { downloadDir: evalPath("../.cache/mongodb-binaries/") } });
try {
  await connectDb(server.getUri("archive_eval"));
  const evaluate = await createEvaluator();
  const ranked = await evaluate(queries);
  const dev = summarize(ranked, queries);
  console.log(`Dev set\n${table(dev)}`);
  const hybrid = dev.hybrid?.overall;
  if (scoreHoldout) {
    holdout = { model, dims, scores: summarize(await evaluate(holdoutQueries), holdoutQueries) };
    writeFileSync(holdoutPath, JSON.stringify(holdout, null, 2) + "\n");
    console.log(`Held-out set, recorded in backend/eval/holdout.json\n${table(holdout.scores)}`);
  }
  const record = !!hybrid && !check && (!baseline || flags.includes("--update-baseline"));
  if (!check) {
    writeFileSync(evalPath("../../docs/SEARCH_EVAL.md"), report(ranked, dev));
    console.log("Wrote docs/SEARCH_EVAL.md");
  }
  if (record) {
    writeFileSync(baselinePath, JSON.stringify({ model, dims, hybrid } satisfies Baseline, null, 2) + "\n");
    console.log("Recorded backend/eval/baseline.json");
  } else if (hybrid && baseline) {
    if (baseline.model !== model || baseline.dims !== dims) throw new Error("The baseline was recorded with another embedding model. Run with --update-baseline.");
    const worse = regressions(hybrid, baseline.hybrid, margin);
    for (const name of metricNames) console.log(`${name}: ${hybrid[name].toFixed(3)} (baseline ${baseline.hybrid[name].toFixed(3)})`);
    if (worse.length) { console.error(`Hybrid search regressed: ${worse.join(", ")}`); process.exitCode = 1; }
  }
} finally {
  await mongoose.disconnect();
  await server.stop();
}
