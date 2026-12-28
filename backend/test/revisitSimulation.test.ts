import { readFileSync } from "node:fs";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createUser, models } from "./helpers.js";
import { dims, items as fixtures, loadVectors, model } from "../eval/lib.js";
import { env } from "../src/config/env.js";
import { createEchoService } from "../src/modules/echoes/service.js";
import { decide } from "../src/modules/revisit/actions.js";
import { createRevisitService } from "../src/modules/revisit/service.js";
import { BruteForceVectorIndex } from "../src/modules/search/vectorIndex.js";
import { encodeVector } from "../src/modules/search/vectors.js";
import { revisitReasons, type RevisitReason } from "../src/shared/revisit.js";
import { recordOpen } from "../src/utils/inbox.js";

const DAY = 86400000, DAYS = 30;
// The day after the newest fixture item was saved.
const start = Date.parse("2026-12-02T09:00:00Z");
// What the simulated person does with each card in turn. "open" is followed by no decision, and "ignore" is nothing at all.
const script = ["done", "later", "open", "letgo", "later", "ignore", "done"] as const;
const waits = [3, 7, 14, 30];

// MongoDB must not expire the simulated lists by the real time.
beforeAll(async () => { await models.RevisitDayModel.collection.dropIndex("revisit_days_ttl"); });
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: start }); });
afterEach(() => { vi.useRealTimers(); });

type Fixture = (typeof fixtures)[number];
/** Lives through the month, checks every day, and returns the figures for the document. */
async function simulate(username: string, library: Fixture[], perDay: 3 | 5 | 7, varied: boolean) {
  const { user: { _id: userId } } = await createUser(username); const vectors = loadVectors()!;
  await models.UserModel.updateOne({ _id: userId }, { $set: { revisitPerDay: perDay } });
  const saved = await models.ContentModel.insertMany(library.map(({ id: _id, tags: _tags, createdAt, ...item }) => ({ ...item, userId, createdAt: new Date(createdAt) })));
  await models.EmbeddingModel.insertMany(saved.map((item, i) => ({ userId, contentId: item._id, model, dims, inputHash: "x", vector: encodeVector(vectors.items.get(library[i]!.id)!) })));
  await models.StarModel.insertMany(saved.filter((_item, i) => i % 7 === 0).map(item => ({ userId, contentId: item._id })));
  const byId = new Map(saved.map(item => [String(item._id), item]));
  const readEchoes = createEchoService({ index: new BruteForceVectorIndex({ model, dims }), space: { model, dims }, minScore: env.ECHO_MIN_SIMILARITY, mayUseAi: async () => true });
  const readToday = createRevisitService({ readEchoes });

  // Kept apart from the database, so that the checks do not rely on what they are checking.
  const finished = new Set<string>(), restingUntil = new Map<string, number>(), snoozes = new Map<string, number>(), opened = new Map<string, number>();
  const reasons = new Map<RevisitReason, number>(), actions = new Map<string, number>(), sizes: number[] = [], seen = new Set<string>();
  let shown = 0, anniversaryDays = 0;
  for (let n = 0; n < DAYS; n++) {
    vi.setSystemTime(start + n * DAY); const now = Date.now();
    const list = (await readToday(userId))!;
    expect(list.date).toBe(new Date(now).toISOString().slice(0, 10)); expect(list.entries.length).toBeLessThanOrEqual(perDay); expect(list.remaining).toBe(list.entries.length);
    const groups = list.entries.flatMap(({ item }) => [`type:${item.type}`, ...(item.link ? [`site:${new URL(item.link).hostname}`] : [])]);
    if (varied) for (const group of groups) expect(groups.filter(other => other === group).length).toBeLessThanOrEqual(2);
    // Fixture items are saved at noon, so these are the whole calendar days one year and six months back.
    const past = [`2025-${list.date.slice(5)}`, list.date.replace("-12-", "-06-")];
    const anniversaries = saved.filter(item => past.includes(item.createdAt.toISOString().slice(0, 10)) && !finished.has(String(item._id)) && (restingUntil.get(String(item._id)) ?? 0) <= now);
    if (anniversaries.length) anniversaryDays++;
    expect(list.entries.some(entry => entry.reasonCode.startsWith("saved_"))).toBe(anniversaries.length > 0);
    // A list is only short when no other item has a reason. "Related" is left out here, because it needs the vectors.
    if (list.entries.length < perDay) for (const [i, { _id, createdAt }] of saved.entries()) {
      const id = String(_id), { intent } = library[i]!, days = (at: number) => Math.floor(now / DAY) - Math.floor(at / DAY);
      if (finished.has(id) || (restingUntil.get(id) ?? 0) > now || list.entries.some(entry => entry.item.id === id)) continue;
      const unopened = !opened.has(id) && days(createdAt.getTime()) >= 7;
      expect(unopened && (intent === "try" || intent === "learn" || i % 7 === 0), `${id} on ${list.date}`).toBe(false);
      expect((intent === "reference" || intent === "inspiration") && days(opened.get(id) ?? createdAt.getTime()) >= 60, `${id} on ${list.date}`).toBe(false);
    }
    for (const { item, reasonCode, reason } of list.entries) {
      expect(finished.has(item.id)).toBe(false); expect(restingUntil.get(item.id) ?? 0).toBeLessThanOrEqual(now); expect(reason).not.toBe("");
      reasons.set(reasonCode, (reasons.get(reasonCode) ?? 0) + 1); seen.add(item.id);
      const step = script[shown++ % script.length]!, { _id } = byId.get(item.id)!;
      actions.set(step, (actions.get(step) ?? 0) + 1); restingUntil.set(item.id, now + 3 * DAY);
      if (step === "open") { await recordOpen({ _id, userId }); opened.set(item.id, now); }
      else if (step !== "ignore") expect(await decide(userId, _id, step)).not.toBeNull();
      if (step === "done" || step === "letgo") finished.add(item.id);
      if (step === "later") {
        const count = snoozes.get(item.id) ?? 0;
        snoozes.set(item.id, count + 1); restingUntil.set(item.id, now + waits[Math.min(count, 3)]! * DAY);
      }
    }
    sizes.push(list.entries.length);
    // Later the same day it is still the same list, with nothing left that was decided.
    vi.setSystemTime(now + 14 * 3600000); const evening = (await readToday(userId))!;
    expect(evening.entries.map(entry => [entry.item.id, entry.reason])).toEqual(list.entries.map(entry => [entry.item.id, entry.reason]));
    expect(evening.remaining).toBe(evening.entries.filter(entry => !entry.action).length);
  }
  return { reasons, sizes, figures: [
    ["Items in the library", library.length], ["Items shown", `${shown} (${seen.size} different)`], ["Full days", `${sizes.filter(size => size === perDay).length} of ${DAYS}`],
    ["Items per day", `${Math.min(...sizes)} to ${Math.max(...sizes)}`], ["Days with an anniversary", anniversaryDays],
    ...revisitReasons.map(code => [`Reason \`${code}\``, reasons.get(code) ?? 0]),
    ...["done", "later", "letgo", "open", "ignore"].map(step => [`Script: ${step}`, actions.get(step) ?? 0]),
  ] };
}

it("keeps every promise over 30 days, with the whole fixture library and with articles only", async () => {
  const mixed = await simulate("mixed", fixtures, 5, true);
  for (const code of revisitReasons) expect(mixed.reasons.get(code) ?? 0, code).toBeGreaterThan(0);
  vi.setSystemTime(start);
  const articles = await simulate("articles", fixtures.filter(item => item.type === "article"), 7, false);
  expect(articles.sizes[0]).toBe(7);

  // docs/REVISIT.md quotes these results, so it has to change with them.
  const table = mixed.figures.map(([name, value], i) => `| ${name} | ${value} | ${articles.figures[i]![1]} |`).join("\n");
  expect(readFileSync(new URL("../../docs/REVISIT.md", import.meta.url), "utf8").replaceAll("\r\n", "\n")).toContain(table);
}, 60_000);
