// Fully offline: cached vectors, an in-memory MongoDB and placeholder settings. Never loads .env.
//   (no flag)          score half A at every threshold, and rewrite docs/ECHOES_EVAL.md
//   --update-baseline  the same, and record half A's scores at the current threshold
//   --half-b           also score half B at the current threshold. Do this once, after the threshold is final:
//                      the scores go to eval/echoes.half-b.json, and this flag is refused while that file exists
//   --check            half A only: the rule still selects the current threshold, and its scores have not dropped; used by CI
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { chooseThreshold, inHalf, MIN_PRECISION, scoreEchoes, subjectOf, thresholds, type EchoLists, type EchoScores, type Half, type ThresholdRow } from "../echoes.js";
import { dims, evalPath, items, loadVectors, model, vectorsName } from "../lib.js";

const flags = process.argv.slice(2);
const unknown = flags.find(flag => !["--check", "--update-baseline", "--half-b"].includes(flag));
if (unknown) throw new Error(`Unknown option ${unknown}`);
const check = flags.includes("--check"), scoreHalfB = flags.includes("--half-b");
if (check && flags.length > 1) throw new Error("--check cannot be combined with other options.");
const margin = 0.02;
interface Saved extends EchoScores { model: string; dims: number; threshold: number }
const baselinePath = evalPath("echoes.baseline.json"), halfBPath = evalPath("echoes.half-b.json");
const read = (path: string): Saved | null => existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
const baseline = read(baselinePath);
let halfB = read(halfBPath);
if (scoreHalfB && halfB) { console.error("Half B has already been scored. Scoring it again after a change would make it a second half A."); process.exit(1); }
if (check && !baseline) { console.error("eval/echoes.baseline.json is missing. Run npm run eval:echoes -- --update-baseline and commit it."); process.exit(1); }
const loaded = loadVectors();
if (!loaded) { console.error(`${vectorsName} is missing.`); process.exit(1); }
const vectors = loaded;

Object.assign(process.env, {
  NODE_ENV: "test", WORKER_ENABLED: "false", MONGOMS_RUNTIME_DOWNLOAD: "false", MONGODB_URI: "mongodb://127.0.0.1/archive_eval",
  JWT_SECRET: "offline-evaluation-placeholder-secret", CLOUD_NAME: "offline", API_KEY: "offline", API_SECRET: "offline", GEMINI_API_KEY: "offline",
  CORS_ORIGINS: "http://localhost", PUBLIC_APP_URL: "http://localhost", EMBEDDING_MODEL: model, EMBEDDING_DIMS: String(dims),
});
const { MongoMemoryServer } = await import("mongodb-memory-server");
const { default: mongoose } = await import("mongoose");
const { env } = await import("../../src/config/env.js");
const { ContentModel, EmbeddingModel, connectDb } = await import("../../src/db.js");
const { CLOSE_SIMILARITY, createEchoService } = await import("../../src/modules/echoes/service.js");
const { BruteForceVectorIndex } = await import("../../src/modules/search/vectorIndex.js");
const { encodeVector } = await import("../../src/modules/search/vectors.js");
const { canonicalizeUrl } = await import("../../src/shared/urls.js");

// Each half is a user of its own, so half A never sees an item of half B.
async function createLibrary(half: Half) {
  const userId = new mongoose.Types.ObjectId((half === "A" ? "1" : "2").repeat(24));
  const members = inHalf(items, half);
  const ids = new Map(members.map(item => [item.id, new mongoose.Types.ObjectId((items.indexOf(item) + 1).toString(16).padStart(24, "0"))]));
  const slugs = new Map([...ids].map(([slug, id]) => [id.toString(), slug]));
  await ContentModel.insertMany(members.map(({ id, tags: _tags, createdAt, ...item }) => ({
    ...item, _id: ids.get(id)!, userId, canonicalUrl: item.link ? canonicalizeUrl(item.link) : "", createdAt: new Date(createdAt),
  })));
  await EmbeddingModel.insertMany(members.map(item => ({ userId, contentId: ids.get(item.id)!, model, dims, inputHash: "eval", vector: encodeVector(vectors.items.get(item.id)!) })));
  const index = new BruteForceVectorIndex({ model, dims });
  let close = 0;
  const lists = async (minScore: number): Promise<EchoLists> => {
    const readEchoes = createEchoService({ index, space: { model, dims }, minScore, mayUseAi: async () => true });
    close = 0;
    const found: EchoLists = new Map();
    for (const [slug, id] of ids) {
      const result = await readEchoes(userId, id);
      if (result?.status !== "ready") throw new Error(`No echoes result for ${slug}`);
      close += result.echoes.filter(echo => echo.similarity === "close").length;
      found.set(slug, result.echoes.map(echo => slugs.get(echo.item.id)!));
    }
    return found;
  };
  return { lists, closeCount: () => close };
}

const percent = (value: number) => (value * 100).toFixed(1) + "%";
const cells = (row: EchoScores) => `${percent(row.precision)} | ${percent(row.coverage)} | ${row.shown}`;
const titles = new Map(items.map(item => [item.id, item.title || item.meta?.title || item.id]));
function report(rows: ThresholdRow[], chosen: ThresholdRow | null, current: EchoLists, close: number) {
  const subjects = [...new Set([...current.keys()].map(subjectOf))];
  const wrong = [...current].flatMap(([id, echoes]) => echoes.filter(other => subjectOf(other) !== subjectOf(id)).map(other => ({ id, other })));
  const shown = scoreEchoes(current).shown;
  return `# Echoes evaluation

Generated by \`npm run eval:echoes\` in \`backend/\`; edit the script, not this file.

Embedding model: \`${model}\`, ${dims} dimensions. The application uses \`ECHO_MIN_SIMILARITY\` = **${threshold.toFixed(2)}**.

## Result on half B

${halfB ? `Scored once, with the threshold chosen on half A (${halfB.threshold.toFixed(2)}). Nothing was changed afterwards.

| Precision@3 | Coverage | Echoes shown |
| ---: | ---: | ---: |
| ${cells(halfB)} |` : "**Not scored yet.** Half B is scored once, after the threshold is final."}

## Choosing the threshold on half A

**Rule, fixed before the first run:** highest coverage with precision@3 of at least ${MIN_PRECISION}. Ties go to the higher precision, then the higher threshold.

| Threshold | Precision@3 | Coverage | Echoes shown |
| ---: | ---: | ---: | ---: |
${rows.map(row => `| ${row === chosen ? `**${row.threshold.toFixed(2)}**` : row.threshold.toFixed(2)} | ${cells(row)} |`).join("\n")}

${chosen ? `The rule selects **${chosen.threshold.toFixed(2)}**.` : "**No threshold meets the rule.**"} These scores are optimistic, because the threshold was chosen on them.

## Half A by subject, at ${threshold.toFixed(2)}

| Subject | Precision@3 | Coverage | Echoes shown |
| --- | ---: | ---: | ---: |
${subjects.map(subject => { const row = scoreEchoes(new Map([...current].filter(([id]) => subjectOf(id) === subject))); return `| ${subject} | ${row.shown ? percent(row.precision) : "-"} | ${percent(row.coverage)} | ${row.shown} |`; }).join("\n")}

Echoes counted as wrong, because the two items have different subjects:

${wrong.map(({ id, other }) => `- ${id} "${titles.get(id)}" → ${other} "${titles.get(other)}"`).join("\n") || "None."}

${close} of the ${shown} echoes are labelled "close" (similarity of at least ${CLOSE_SIMILARITY}). That boundary was set by hand, not evaluated, and does not affect which echoes appear.

## Method

- **Data:** the ${items.length} synthetic items and cached vectors of the [search evaluation](SEARCH_EVAL.md): ten subjects with 20 items each. No real user data and no API calls.
- **"Related" is a proxy:** two items count as related if they have the same subject, which is the first part of the fixture ID (\`recipe-01\` and \`recipe-02\`). Nobody judged the pairs.
- **Two fixed halves:** odd-numbered items are half A and even-numbered items half B, so each has ten items of every subject. Each half is a separate library, so half A's scores say nothing about half B's items.
- **Echoes:** made by the application's own service, up to three per item, at each threshold.
- **Precision@3:** for each item with at least one echo, the share of its echoes (up to three) with the same subject; then the average over those items. Random echoes would score about ${percent(9 / 99)}.
- **Coverage:** the share of items that get at least one echo.
- **Half B** is scored with \`eval:echoes -- --half-b\`, which stores the result in \`backend/eval/echoes.half-b.json\` and refuses to run again. Later runs only copy it here. A new choice of threshold needs new held-out items.
- **Regression check:** CI fails if the rule no longer selects the application's threshold on half A, or if half A's precision@3 or coverage at that threshold falls more than ${margin} below \`backend/eval/echoes.baseline.json\`. It never scores half B.

## Limits

- **The proxy is wrong in both directions.** Items of different subjects can be truly related, such as a note about language practice and an article on Japanese phrases, and count as mistakes here. Items of the same subject can have nothing in common, such as a car service and a dream, both under \`note\`, and count as correct. \`note\` and \`quote\` are kinds of item rather than topics, so their rows mean the least. The scores show whether echoes stay within a subject, not whether a person would find them useful. Dismissals from real use would be better evidence.
- **Small and synthetic:** one item is worth one point of coverage in each half. Both halves have the same author and subjects, so half B checks the choice of threshold, not other kinds of content. The search evaluation used all ${items.length} items before, though not to choose this threshold.
- **Library size matters:** coverage depends on how many items a library has on a subject. Larger, denser archives will have more echoes, and more chances for a wrong one.
- **The threshold suits this embedding model** and short items. Another model needs a new evaluation.
`;
}

const threshold = env.ECHO_MIN_SIMILARITY;
const server = await MongoMemoryServer.create({ binary: { downloadDir: evalPath("../.cache/mongodb-binaries/") } });
try {
  await connectDb(server.getUri("archive_eval"));
  const libraryA = await createLibrary("A");
  const rows: ThresholdRow[] = [];
  for (const value of thresholds) rows.push({ threshold: value, ...scoreEchoes(await libraryA.lists(value)) });
  const chosen = chooseThreshold(rows);
  console.log("Half A\nthreshold  precision@3  coverage  shown");
  for (const row of rows) console.log(`${row === chosen ? "*" : " "} ${row.threshold.toFixed(2)}     ${percent(row.precision).padStart(6)}       ${percent(row.coverage).padStart(6)}    ${row.shown}`);
  console.log(chosen ? `The rule selects ${chosen.threshold.toFixed(2)}; ECHO_MIN_SIMILARITY is ${threshold.toFixed(2)}.` : "No threshold meets the rule.");
  const agrees = chosen?.threshold === threshold;
  const current = await libraryA.lists(threshold), close = libraryA.closeCount(), scores = scoreEchoes(current);

  if (check) {
    if (baseline!.model !== model || baseline!.dims !== dims) throw new Error("The baseline was recorded with another embedding model. Run with --update-baseline.");
    if (!agrees) { console.error("ECHO_MIN_SIMILARITY is not the threshold the rule selects."); process.exitCode = 1; }
    for (const name of ["precision", "coverage"] as const) {
      console.log(`${name}: ${scores[name].toFixed(3)} (baseline ${baseline![name].toFixed(3)})`);
      if (scores[name] < baseline![name] - margin) { console.error(`Echoes regressed: ${name}`); process.exitCode = 1; }
    }
  } else {
    if (scoreHalfB) {
      if (!agrees) throw new Error("Set ECHO_MIN_SIMILARITY to the threshold the rule selects before scoring half B.");
      halfB = { model, dims, threshold, ...scoreEchoes(await (await createLibrary("B")).lists(threshold)) };
      writeFileSync(halfBPath, JSON.stringify(halfB, null, 2) + "\n");
      console.log(`Half B, recorded in backend/eval/echoes.half-b.json: precision@3 ${percent(halfB.precision)}, coverage ${percent(halfB.coverage)}, ${halfB.shown} shown`);
    }
    if (flags.includes("--update-baseline")) {
      if (!agrees) throw new Error("Set ECHO_MIN_SIMILARITY to the threshold the rule selects before recording a baseline.");
      writeFileSync(baselinePath, JSON.stringify({ model, dims, threshold, ...scores } satisfies Saved, null, 2) + "\n");
      console.log("Recorded backend/eval/echoes.baseline.json");
    }
    writeFileSync(evalPath("../../docs/ECHOES_EVAL.md"), report(rows, chosen, current, close));
    console.log("Wrote docs/ECHOES_EVAL.md");
  }
} finally {
  await mongoose.disconnect();
  await server.stop();
}
