import { expect, it, vi } from "vitest";
import { Types } from "mongoose";
import { createAskService, FAILED_ANSWER, NOT_FOUND_ANSWER } from "../src/modules/ask/service.js";
import { TextModelError, type TextRequest } from "../src/integrations/llm.js";
import type { SearchResult } from "../src/shared/contentSchema.js";

const saved = (title: string, notes = "") => ({ _id: new Types.ObjectId().toString(), title, notes, type: "note", link: "", tags: [], meta: {}, intent: null, why: null }) as unknown as SearchResult;
const json = (value: object) => JSON.stringify({ citations: [], confidence: "high", ...value });
function service(items: SearchResult[], ...replies: (string | Error)[]) {
  const generate = vi.fn(async (_request: TextRequest) => { const next = replies.shift(); if (next === undefined || next instanceof Error) throw next ?? new Error("No reply left"); return next; });
  const search = vi.fn(async (_userId: Types.ObjectId, _query: string) => items);
  const ask = createAskService({ model: { model: "fake", generate }, search });
  const userId = new Types.ObjectId();
  return { generate, search, ask: (question: string, history?: Parameters<typeof ask>[0]["history"]) => ask({ userId, question, ...(history ? { history } : {}) }) };
}
it("answers without contacting the model when nothing was retrieved", async () => {
  const { ask, generate } = service([]);
  expect(await ask("bees?")).toMatchObject({ outcome: "refused", answer: NOT_FOUND_ANSWER, citations: [], confidence: "none" });
  expect(generate).not.toHaveBeenCalled();
});
it("replaces whatever the model wrote with the refusal when it found nothing", async () => {
  const { ask } = service([saved("Loaf")], json({ answer_markdown: "Paris is the capital.", confidence: "none" }));
  expect(await ask("capital?")).toMatchObject({ outcome: "refused", answer: NOT_FOUND_ANSWER });
});
it.each([["invalid JSON", "oops"], ["a blocked reply", new TextModelError("invalid_response")], ["nothing but a URL", json({ answer_markdown: "https://x.example [i1]" })]])(
  "retries once after %s, then gives a safe answer", async (_name, bad) => {
    const recovered = service([saved("Loaf")], bad, json({ answer_markdown: "Yes [i1]" }));
    expect(await recovered.ask("q")).toMatchObject({ outcome: "answered", answer: "Yes [1]" });
    const failed = service([saved("Loaf")], bad, bad);
    expect(await failed.ask("q")).toMatchObject({ outcome: "failed", answer: FAILED_ANSWER, citations: [], confidence: "none" });
    expect(failed.generate).toHaveBeenCalledTimes(2);
  });
it("gives the model 30 seconds and one retry", async () => {
  const { ask, generate } = service([saved("Loaf")], json({ answer_markdown: "Yes [i1]" }));
  await ask("q"); expect(generate.mock.calls[0]![0]).toMatchObject({ timeoutMs: 30000, retries: 1 });
});
it("passes provider outages on without trying again", async () => {
  const { ask, generate } = service([saved("Loaf")], new TextModelError("timeout"));
  await expect(ask("q")).rejects.toMatchObject({ reason: "timeout" }); expect(generate).toHaveBeenCalledOnce();
});
const history = [{ role: "user" as const, content: "bread?", sources: [] }, { role: "assistant" as const, content: "Two [1][2]", sources: [{ n: 1, title: "Loaf" }, { n: 2, title: "Focaccia" }] }];
it("resolves references before retrieval, and only when there is history", async () => {
  const follow = service([saved("Focaccia")], json({ question: "Tell me about the focaccia" }), json({ answer_markdown: "Dimple it [i1]" }));
  await follow.ask("the second one?", history);
  expect(follow.search.mock.calls[0]![1]).toBe("Tell me about the focaccia");
  expect(follow.generate.mock.calls[0]![0].prompt).toContain("[2] Focaccia");
  expect(follow.generate.mock.calls[1]![0].prompt).toMatch(/the second one\?[\s\S]*Tell me about the focaccia/);
  const first = service([saved("Focaccia")], json({ answer_markdown: "Dimple it [i1]" }));
  await first.ask("focaccia?"); expect(first.generate).toHaveBeenCalledOnce();
});
it.each([["fails", new TextModelError("timeout")], ["is malformed", "{"], ["is blank", '{"question":" "}']])("uses the question as typed when the rewrite %s", async (_name, reply) => {
  const { ask, search } = service([saved("Focaccia")], reply, json({ answer_markdown: "Dimple it [i1]" }));
  expect(await ask("the second one?", history)).toMatchObject({ outcome: "answered" });
  expect(search.mock.calls[0]![1]).toBe("the second one?");
});
