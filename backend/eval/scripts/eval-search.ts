// Fully offline: cached vectors, an in-memory MongoDB and placeholder settings. Never loads .env.
//   (no flag)          run, rewrite docs/SEARCH_EVAL.md, and record a baseline if there is none
//   --update-baseline  the same, replacing the baseline
//   --check            compare with the baseline only; used by CI
//   --holdout          also score the held-out queries. Do this once, after all settings are final:
//                      the scores go to eval/holdout.json, and this flag is refused while that file exists
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import type { Types } from "mongoose";
import { categories, dims, evalPath, holdoutQueries, items, loadVectors, model, queries, vectorsName, type EvalQuery } from "../lib.js";
import type { Fusion } from "../../src/modules/search/ranking.js";
import { cause, findDemotions, type Demotion, type WordMatch } from "../diagnostics.js";
import { chooseSetting, type GridRow } from "../grid.js";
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
let holdout: { model: string; dims: number; settings: Fusion & { minScore: number }; scores: Summary } | null = existsSync(holdoutPath) ? JSON.parse(readFileSync(holdoutPath, "utf8")) : null;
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
const { wordReasons } = await import("../../src/modules/search/matchReasons.js");
const { toContentDTO } = await import("../../src/utils/contentDTO.js");
const { cosineSimilarity, equalFusion } = await import("../../src/modules/search/ranking.js");
const { encodeVector } = await import("../../src/modules/search/vectors.js");

const userId = new mongoose.Types.ObjectId("0".repeat(23) + "1");
const minScore = env.SEARCH_MIN_SIMILARITY;
const fusion: Fusion = { lexicalWeight: env.SEARCH_LEXICAL_WEIGHT, lexicalTop: env.SEARCH_LEXICAL_TOP };
// The grid and the diagnosis describe search before tuning, so they keep its threshold.
const untunedMinScore = 0.5;
const lexicalWeights = [0, 0.25, 0.5, 1], lexicalTops = [5, 10, 50];

interface Effect { label: string; scores: Summary[string]; results: number }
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
  const vectorSearch = (minScore: number) => async (query: string) => (await index.search(userId, byText.get(query)!, { limit: SEARCH_LIMIT, minScore })).map(match => match.contentId);
  const hybridSearch = (fusion: Fusion, minScore: number, now = Date.parse("2026-12-27T00:00:00Z")) => {
    const search = createSearchService({ index, minScore, fusion, embedQuery: async query => byText.get(query)!, now: () => now });
    return async (query: string) => {
      const { mode, results } = await search(userId, query);
      if (mode !== "hybrid") throw new Error("Hybrid search fell back to words during the evaluation");
      return results.map(item => item._id);
    };
  };
  const methods: [Method, (query: string) => Promise<string[]>][] = [
    // What GET /content/search did before hybrid search: substring matches, newest first.
    ["legacy", async query => (await ContentModel.find({ userId, ...await substringFilter(query) }).sort({ createdAt: -1, _id: -1 }).limit(SEARCH_LIMIT).select("_id").lean())
      .map((item: { _id: Types.ObjectId }) => item._id.toString())],
    ["lexical", query => lexicalSearch({ userId }, query, SEARCH_LIMIT)],
    ...(vectors ? [
      ["vector", vectorSearch(minScore)],
      ["hybrid", hybridSearch(fusion, minScore)],
    ] as [Method, (query: string) => Promise<string[]>][] : []),
  ];
  async function runAll(run: (query: string) => Promise<string[]>, queries: EvalQuery[]) {
    const lists = new Map<string, string[]>();
    for (const query of queries) lists.set(query.id, (await run(query.query)).map(id => slugs.get(id)!));
    return lists;
  }
  // Dev queries only: settings must never be chosen on the held-out set.
  async function searchGrid(): Promise<GridRow[]> {
    const rows: GridRow[] = [];
    for (const lexicalWeight of lexicalWeights) for (const lexicalTop of lexicalTops) {
      const lists = await runAll(hybridSearch({ lexicalWeight, lexicalTop }, untunedMinScore), queries);
      const { hybrid } = summarize(new Map([["hybrid", lists]]), queries);
      rows.push({ lexicalWeight, lexicalTop, overall: hybrid!.overall, exact: hybrid!.exact });
    }
    return rows;
  }
  // What the threshold and the recency boost each change, with the application's fusion.
  async function measureEffects(): Promise<Effect[]> {
    const effects: Effect[] = [];
    for (const [label, search] of [
      [`Threshold ${untunedMinScore} (before)`, hybridSearch(fusion, untunedMinScore)],
      [`Threshold ${minScore} (now)`, hybridSearch(fusion, minScore)],
      // At an infinitely late time every item is too old for the boost, and the fixtures have no stars.
      [`Threshold ${minScore}, no recency boost`, hybridSearch(fusion, minScore, Infinity)],
    ] as const) {
      const lists = await runAll(search, queries);
      effects.push({ label, scores: summarize(new Map([["hybrid", lists]]), queries).hybrid!, results: [...lists.values()].reduce((sum, list) => sum + list.length, 0) / queries.length });
    }
    return effects;
  }
  // Asks the text index about one word at a time, so stemming and stop words are MongoDB's own.
  async function matchesByItem(query: string) {
    const byItem = new Map<string, WordMatch[]>();
    for (const word of new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu))) {
      const rows = await ContentModel.find({ userId, $text: { $search: word } }).populate<{ tags: { _id: Types.ObjectId; title: string }[] }>("tags", "_id title").lean();
      for (const row of rows) {
        const slug = slugs.get(row._id.toString())!;
        byItem.set(slug, [...byItem.get(slug) ?? [], { word, fields: wordReasons(toContentDTO(row), word), items: rows.length }]);
      }
    }
    return byItem;
  }
  async function diagnose(): Promise<Demotion[]> {
    const ranked = { vector: await runAll(vectorSearch(untunedMinScore), queries), lexical: await runAll(query => lexicalSearch({ userId }, query, SEARCH_LIMIT), queries), hybrid: await runAll(hybridSearch(equalFusion, untunedMinScore), queries) };
    const demotions: Demotion[] = [];
    for (const query of queries) {
      const matches = await matchesByItem(query.query);
      const lists = { vector: ranked.vector.get(query.id)!, lexical: ranked.lexical.get(query.id)!, hybrid: ranked.hybrid.get(query.id)! };
      demotions.push(...findDemotions(query, lists, id => matches.get(id) ?? []));
    }
    return demotions;
  }
  const evaluate = async (queries: EvalQuery[]): Promise<Ranked> => {
    const ranked: Ranked = new Map();
    for (const [name, run] of methods) ranked.set(name, await runAll(run, queries));
    return ranked;
  };
  return { evaluate, diagnose, searchGrid, measureEffects };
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
function similaritySection(effects: Effect[]) {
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

\`SEARCH_MIN_SIMILARITY\` is ${minScore}: just below the 5th percentile of expected pairs, rounded down to 0.05. A good threshold keeps nearly all expected pairs and drops most others. Unlabelled pairs can still be loosely related.

| Query-item pairs | 5th pct | 25th | Median | 75th | 95th | At or above threshold |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
${row("Expected", relevant)}
${row("All others", other)}

Effect on hybrid search:

| Setting | Recall@5 | Recall@10 | MRR | Exact MRR | Results per query |
| --- | ---: | ---: | ---: | ---: | ---: |
${effects.map(({ label, scores: { overall, exact }, results }) => `| ${label} | ${percent(overall.recall5)} | ${percent(overall.recall10)} | ${overall.mrr.toFixed(3)} | ${exact.mrr.toFixed(3)} | ${results.toFixed(1)} |`).join("\n")}
`;
}
function diagnosticsSection(demotions: Demotion[]) {
  if (!demotions.length) return "\n## Why fusion lowered expected items (dev set)\n\nIt lowered none.\n";
  const blockers = demotions.flatMap(item => item.blockers);
  const share = (count: number, of: number) => `${count} of ${of} (${Math.round(count / of * 100)}%)`;
  const having = (test: (blocker: typeof blockers[number]) => boolean) => share(blockers.filter(test).length, blockers.length);
  const single = blockers.filter(blocker => cause(blocker) === "one word").map(blocker => blocker.matches[0]!);
  const inTitle = single.filter(match => match.fields.includes("title")).length;
  const onlyTag = single.filter(match => match.fields.every(field => field === "tag")).length;
  const counts = new Map<string, number>();
  for (const { word } of single) counts.set(word, (counts.get(word) ?? 0) + 1);
  const words = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([word, count]) => `${word} (${count})`).join(", ");
  const affected = new Set(demotions.map(item => item.query.id));
  const reason = (blocker: typeof blockers[number]) => cause(blocker) !== "recency boost" && blocker.matches.length
    ? blocker.matches.map(match => `"${match.word}" in ${match.fields.join(", ")}`).join("; ") : cause(blocker);
  return `
## Why fusion lowered expected items (dev set)

This is the diagnosis that led to weighted fusion. It describes the previous equal-weight fusion with a similarity threshold of ${untunedMinScore}, not current results.

It ranked an expected item lower than vector search did in ${share(affected.size, queries.length)} queries: ${categories.map(category =>
    `${new Set(demotions.filter(item => item.query.category === category).map(item => item.query.id)).size} ${category}`).join(", ")}. A query with several expected items can appear more than once, giving ${demotions.length} cases and ${blockers.length} placements of an unexpected item above an expected one.

**Patterns**

- **One shared word is enough.** ${having(blocker => cause(blocker) === "one word")} placements matched a single word of the query, and ${having(blocker => cause(blocker) === "several words")} matched several. The words are mostly general ones; the most frequent were ${words}.
- **Where the word was.** Of the ${single.length} single-word matches, ${inTitle} were in a title (the highest text weight), ${onlyTag} only in a tag, and ${single.length - inTitle - onlyTag} only in other text.
- **Appearing in both lists beats being right in one.** In ${share(demotions.filter(item => item.lexicalRank === null).length, demotions.length)} cases the expected item shared no indexed word with the query, so it scored from the vector list alone, while ${having(blocker => blocker.vectorRank !== null && blocker.lexicalRank !== null)} placements were in both lists. With equal weights and k = 60, even rank 50 in both lists (2/110) beats rank 1 in one (1/61), so any single-word match that also passes the similarity threshold outranks the best vector result if that result shares no word with the query.
- **The threshold does not filter these out.** ${having(blocker => (blocker.vectorRank ?? 51) > 10)} placements were outside the vector top 10, or not in its results at all.
- **Rare words are not safer.** ${share(single.filter(match => match.items <= 4).length, single.length)} single-word matches were on words found in four items or fewer, so ignoring only the most common words would not fix this.
- **The recency boost matters less.** ${having(blocker => cause(blocker) === "recency boost")} placements happened only because the unexpected item was newer: the boost is up to 5%, while neighbouring ranks near the top differ by under 2%.

"Expected (words)" is the expected item's rank in the word results. Up to three unexpected items placed above it are shown, with the matching word and field. Field names use the application's approximate stemming.

| Query | Expected (words) | Vector | Hybrid | Placed above it |
| --- | --- | ---: | ---: | --- |
${demotions.map(({ query, expected, vectorRank, hybridRank, lexicalRank, blockers }) => `| ${query.category}: ${query.query} | ${expected} (${lexicalRank ?? "none"}) | ${vectorRank} | ${hybridRank ?? "none"} | ${
    blockers.slice(0, 3).map(blocker => `${blocker.id}: ${reason(blocker)}`).join("<br>")}${blockers.length > 3 ? `<br>and ${blockers.length - 3} more` : ""} |`).join("\n")}
`;
}
function gridSection(rows: GridRow[]) {
  if (!rows.length) return "";
  const chosen = chooseSetting(rows);
  const cells = ({ recall5, recall10, mrr }: Scores) => `${percent(recall5)} | ${percent(recall10)} | ${mrr.toFixed(3)}`;
  return `
## Fusion settings (dev set)

Score = 1 / (60 + vector rank) + w / (60 + word rank), where only the first N word matches count. Other word matches are listed after everything else. All rows use the similarity threshold from before tuning, ${untunedMinScore}. The last row, w = 1 with N = 50, is the previous equal-weight fusion.

| w | N | Recall@5 | Recall@10 | MRR | Exact Recall@5 | Exact Recall@10 | Exact MRR |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${rows.map(row => `| ${row === chosen ? `**${row.lexicalWeight}** | **${row.lexicalTop}**` : `${row.lexicalWeight} | ${row.lexicalTop}`} | ${cells(row.overall)} | ${cells(row.exact)} |`).join("\n")}

**Rule, fixed before running the grid:** highest overall MRR, among settings where no exact-query metric is below the previous fusion. Ties go to higher Recall@5, then Recall@10, then the larger w (synthetic queries under-represent names and codes, which words match best), then the smaller N. It selects the setting in bold, **w = ${chosen.lexicalWeight}, N = ${chosen.lexicalTop}**; the application uses w = ${fusion.lexicalWeight}, N = ${fusion.lexicalTop}.
`;
}
function report(ranked: Ranked, dev: Summary, demotions: Demotion[], grid: GridRow[], effects: Effect[]) {
  const best = ranked.get("hybrid");
  const missed = best && queries.filter(query => score(best.get(query.id)!, query.expected).recall10 === 0);
  return `# Search evaluation

Generated by \`npm run eval:search\` in \`backend/\`; edit the script, not this file.

${vectors ? `Embedding model: \`${model}\`, ${dims} dimensions.` : `**Vector and hybrid search have not been measured yet.** They need \`backend/${vectorsName}\`, which \`npm run eval:embed\` creates. Nothing here shows whether hybrid search is better.`}

## Held-out set

${holdout ? `The headline result: ${holdoutQueries.length} queries that played no part in choosing settings, scored once with word weight ${holdout.settings.lexicalWeight}, top ${holdout.settings.lexicalTop} word matches and similarity threshold ${holdout.settings.minScore}.\n\n${tables(holdout.scores, holdoutQueries)}` : "**Not scored yet.** These queries are scored once, after every setting is final.\n"}
## Dev set

Settings may be chosen on these queries, so these scores are optimistic.

${tables(dev, queries)}${similaritySection(effects)}${missed ? `
## Dev queries hybrid search missed entirely in the top 10

${missed.map(query => `- ${query.category}: "${query.query}" (expected ${query.expected.join(", ")})`).join("\n") || "None."}
` : ""}${gridSection(grid)}${vectors ? diagnosticsSection(demotions) : ""}
## Methodology

- **Data:** ${items.length} synthetic items across ten subjects, each saved by one user, in \`backend/eval/fixtures/items.json\`. No real user data.
- **Queries:** \`backend/eval/queries.json\` is the dev set, used to choose settings. \`backend/eval/queries.holdout.json\` is the held-out set: ${holdoutQueries.length} queries written and committed before any tuning, and scored once with \`eval:search -- --holdout\`. *Exact* queries share words with the item, *paraphrase* queries say the same thing differently, and *vague* queries describe a mood or idea.
- **Choosing settings:** on dev queries only, in this order. First the fusion grid of ${lexicalWeights.length * lexicalTops.length} settings (w in ${lexicalWeights.join(", ")}; N in ${lexicalTops.join(", ")}) at the old threshold, using the rule given above; then the similarity threshold from the dev score distribution. The grid was not rerun at the new threshold. Chosen: **w = ${fusion.lexicalWeight}, N = ${fusion.lexicalTop}, threshold ${minScore}**. A cutoff on word-match strength was not tried.
- **Held-out scoring:** once, after those choices were committed. Nothing was changed afterwards. The scores are stored in \`backend/eval/holdout.json\`, and later runs only copy them here. New tuning needs new held-out queries.
- **Labels are fixed:** items, queries and expected answers were written before any search method was run on them, and must not be changed to make a method win. Correct a label only if it is wrong whatever the results say.
- **Methods:** *legacy* is the previous substring search, newest first. *lexical* is the weighted text index with the substring fallback. *vector* is cosine similarity alone. *hybrid* is the search the API serves. All four return at most ${SEARCH_LIMIT} items, and run the application's own code.
- **Metrics:** Recall@k is the share of expected items in the first k results. MRR is the mean of 1/rank of the first expected item, or 0 if none is returned.
- **Reproducible:** cached vectors, in-memory MongoDB, fixed IDs and a fixed clock.
- **Regression check:** CI fails if overall hybrid dev Recall@5, Recall@10 or MRR falls more than ${margin} below \`backend/eval/baseline.json\`.

## Limits

Both sets are small: one query is worth ${(100 / queries.length).toFixed(1)} points overall on dev and ${(100 / holdoutQueries.length).toFixed(1)} on holdout, so small differences are noise. A perfect held-out score means these queries are too easy to show the remaining errors, not that search has none: hybrid and vector search differ on it by only a few queries. The items and queries share one author, and expected answers are not exhaustive. Some paraphrase queries still share an ordinary word with their item, which helps lexical search. Real archives are messier. The threshold and weights suit this embedding model and these short items; other models or longer notes may need different values. The held-out queries were written by the same author after the dev results were known, though without running any search on them.
`;
}

const server = await MongoMemoryServer.create({ binary: { downloadDir: evalPath("../.cache/mongodb-binaries/") } });
try {
  await connectDb(server.getUri("archive_eval"));
  const { evaluate, diagnose, searchGrid, measureEffects } = await createEvaluator();
  const ranked = await evaluate(queries);
  const dev = summarize(ranked, queries);
  console.log(`Dev set\n${table(dev)}`);
  const hybrid = dev.hybrid?.overall;
  if (scoreHoldout) {
    holdout = { model, dims, settings: { ...fusion, minScore }, scores: summarize(await evaluate(holdoutQueries), holdoutQueries) };
    writeFileSync(holdoutPath, JSON.stringify(holdout, null, 2) + "\n");
    console.log(`Held-out set, recorded in backend/eval/holdout.json\n${table(holdout.scores)}`);
  }
  const record = !!hybrid && !check && (!baseline || flags.includes("--update-baseline"));
  if (!check) {
    writeFileSync(evalPath("../../docs/SEARCH_EVAL.md"), report(ranked, dev, vectors ? await diagnose() : [], vectors ? await searchGrid() : [], vectors ? await measureEffects() : []));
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
