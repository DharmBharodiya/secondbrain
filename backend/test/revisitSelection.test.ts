import { describe, expect, it } from "vitest";
import { addDays, addMonths, isTimeZone, localCalendar, nextDayStart } from "../src/modules/revisit/calendar.js";
import { ageFactor, formatAgo, isCandidate, rules, scoreItem, selectRevisit, type RecentItem, type RevisitItem } from "../src/modules/revisit/selection.js";
import { revisitReasons } from "../src/shared/revisit.js";

const now = new Date("2026-12-28T09:00:00Z"), day = 86400000;
const ago = (days: number) => new Date(now.getTime() - days * day);
let next = 0;
const make = (fields: Partial<RevisitItem> = {}): RevisitItem => ({
  id: String(++next).padStart(4, "0"), type: `type-${next}`, link: null, intent: null, starred: false, createdAt: ago(20), lastOpenedAt: null,
  archivedAt: null, revisitDoneAt: null, nextRevisitAt: null, lastRevisitShownAt: null, ...fields,
});
const context = (related: [string, RecentItem][] = [], timeZone = "UTC", at = now) => ({ now: at, toLocalDate: localCalendar(timeZone), related: new Map(related) });
const reason = (fields: Partial<RevisitItem>, timeZone?: string) => scoreItem(make(fields), context([], timeZone))?.reason ?? null;

describe("candidates", () => {
  it.each([
    ["plain", {}, true], ["archived", { archivedAt: ago(1) }, false], ["done", { revisitDoneAt: ago(100) }, false],
    ["due now", { nextRevisitAt: now }, true], ["not due yet", { nextRevisitAt: new Date(now.getTime() + 1) }, false],
    ["shown 3 days ago", { lastRevisitShownAt: ago(3) }, true], ["shown just under 3 days ago", { lastRevisitShownAt: new Date(ago(3).getTime() + 1) }, false],
  ] as const)("%s", (_name, fields, expected) => { expect(isCandidate(make(fields), now)).toBe(expected); });
});

describe("reasons", () => {
  it.each(["try", "learn"] as const)("to %s: only from 7 days after saving, and only if never opened", intent => {
    expect(reason({ intent, createdAt: ago(9) })).toEqual({ code: `${intent}_unopened`, text: `You saved this to ${intent} 9 days ago and haven't opened it` });
    expect(reason({ intent, createdAt: ago(7) })?.code).toBe(`${intent}_unopened`);
    expect(reason({ intent, createdAt: ago(6) })).toBeNull();
    expect(reason({ intent, createdAt: ago(9), lastOpenedAt: ago(5) })).toBeNull();
  });
  it("starred: only from 7 days after saving, and only if never opened", () => {
    expect(reason({ starred: true, createdAt: ago(12) })).toEqual({ code: "starred_unopened", text: "You starred this but haven't opened it since you saved it 12 days ago" });
    expect(reason({ starred: true, createdAt: ago(6) })).toBeNull(); expect(reason({ starred: true, lastOpenedAt: ago(5) })).toBeNull(); expect(reason({})).toBeNull();
  });
  it("related: names the recent item, and skips an item that is itself recent", () => {
    const recent = (event: "saved" | "opened", days: number): RecentItem => ({ id: "recent", title: "Sourdough", event, at: ago(days) });
    const explain = (fields: Partial<RevisitItem>, item: RecentItem) => { const it = make(fields); return scoreItem(it, context([[it.id, item]]))?.reason ?? null; };
    expect(explain({}, recent("saved", 1))).toEqual({ code: "related_recent", text: 'Related to "Sourdough", which you saved yesterday', relatedId: "recent" });
    expect(explain({}, recent("opened", 0))?.text).toBe('Related to "Sourdough", which you opened today');
    expect(explain({ createdAt: ago(2) }, recent("saved", 1))).toBeNull(); expect(explain({ lastOpenedAt: ago(2) }, recent("saved", 1))).toBeNull();
  });
  it("anniversaries: exactly one year or six months ago, to the day", () => {
    const saved = (date: string) => reason({ createdAt: new Date(`${date}T20:00:00Z`) });
    expect(saved("2025-12-28")).toEqual({ code: "saved_one_year_ago", text: "You saved this one year ago today" });
    expect(saved("2026-06-28")).toEqual({ code: "saved_six_months_ago", text: "You saved this six months ago today" });
    for (const date of ["2025-12-27", "2025-12-29", "2026-06-27", "2026-06-29", "2024-12-28"]) expect(saved(date)).toBeNull();
  });
  it("reference and inspiration: not opened for 60 days, counted from the last open or the save", () => {
    expect(reason({ intent: "reference", createdAt: ago(60) })).toEqual({ code: "not_opened_lately", text: "You saved this as a reference 2 months ago and haven't opened it" });
    expect(reason({ intent: "inspiration", createdAt: ago(300), lastOpenedAt: ago(90) })?.text).toBe("You saved this for inspiration and last opened it 3 months ago");
    expect(reason({ intent: "reference", createdAt: ago(59) })).toBeNull(); expect(reason({ intent: "reference", createdAt: ago(300), lastOpenedAt: ago(59) })).toBeNull();
    expect(reason({ intent: "share", createdAt: ago(100) })).toBeNull();
  });
  it("words ages plainly", () => {
    expect([0, 1, 2, 59, 60, 364, 365, 729, 730, 1100].map(formatAgo)).toEqual(["today", "yesterday", "2 days ago", "59 days ago", "2 months ago", "12 months ago", "over a year ago", "over a year ago", "over 2 years ago", "over 3 years ago"]);
  });
});

describe("scores", () => {
  it("keep the order of the reasons at any age", () => {
    expect(rules.map(rule => rule.code)).toEqual(revisitReasons);
    // The next rule's best score, for its oldest item, stays below this rule's worst.
    for (const [index, rule] of rules.slice(1).entries()) {
      const best = rule.code === "saved_six_months_ago" ? ageFactor(184) : ageFactor(100000);
      const worst = rules[index]!.code === "saved_six_months_ago" ? ageFactor(181) : ageFactor(0);
      expect(rule.weight * best).toBeLessThan(rules[index]!.weight * worst);
    }
  });
  it("give an item its first reason, and put older items first within a reason", () => {
    expect(reason({ intent: "try", starred: true })?.code).toBe("try_unopened");
    const items = [make({ intent: "learn", createdAt: ago(300) }), make({ intent: "try", createdAt: ago(8) }), make({ intent: "try", createdAt: ago(80) })];
    expect(selectRevisit(items, context(), 5).map(({ item }) => item.id)).toEqual([items[2]!.id, items[1]!.id, items[0]!.id]);
  });
  it("do not depend on the order items are read in", () => {
    const items = Array.from({ length: 12 }, () => make({ intent: "try" }));
    const ids = (list: RevisitItem[]) => selectRevisit(list, context(), 7).map(({ item }) => item.id);
    expect(ids([...items].reverse())).toEqual(ids(items)); expect(ids(items)).toHaveLength(7);
  });
});

describe("diversity", () => {
  it("prefers at most two items of one type", () => {
    const items = [...Array.from({ length: 5 }, () => make({ intent: "try", type: "article", createdAt: ago(200) })), make({ intent: "learn", type: "note" }), make({ intent: "learn", type: "quote" })];
    const types = (perDay: number) => selectRevisit(items, context(), perDay).map(({ item }) => item.type);
    expect(types(3)).toEqual(["article", "article", "note"]);
    // A third article only comes in once every varied item has a place.
    expect(types(5)).toEqual(["article", "article", "article", "note", "quote"]);
    expect(types(7)).toEqual([...Array(5).fill("article"), "note", "quote"]);
  });
  it("prefers at most two items of one site, whatever their type, ignoring www", () => {
    const items = ["https://a.example/1", "https://www.a.example/2", "https://a.example/3", "https://b.example/1", null, null, null].map(link => make({ intent: "try", link }));
    const links = (perDay: number) => selectRevisit(items, context(), perDay).map(({ item }) => item.link);
    expect(links(5)).toEqual(["https://a.example/1", "https://www.a.example/2", "https://b.example/1", null, null]);
    expect(links(7)).toEqual(items.map(item => item.link));
  });
  it.each([3, 5, 7])("fills all %i places by score when a library holds only articles", perDay => {
    const items = Array.from({ length: 10 }, (_, i) => make({ intent: "try", type: "article", link: `https://a.example/${i}`, createdAt: ago(100 - i) }));
    expect(selectRevisit(items, context(), perDay).map(({ item }) => item.id)).toEqual(items.slice(0, perDay).map(item => item.id));
    expect(selectRevisit(items.slice(0, 2), context(), perDay)).toHaveLength(2); // Nothing left to add.
  });
  it("fills up with the best of the rest, in score order", () => {
    const articles = Array.from({ length: 4 }, () => make({ intent: "try", type: "article" })), note = make({ intent: "learn", type: "note" });
    const types = (items: RevisitItem[]) => selectRevisit(items, context(), 5).map(({ item }) => item.type);
    expect(types([...articles, note])).toEqual([...Array(4).fill("article"), "note"]);
    expect(types([make({ starred: true, type: "article" }), ...articles])).toEqual(Array(5).fill("article"));
    const starred = make({ starred: true, type: "article" });
    expect(selectRevisit([starred, ...articles], context(), 5).at(-1)!.item.id).toBe(starred.id);
  });
  it.each([3, 5, 7])("never lists more than %i", perDay => {
    expect(selectRevisit(Array.from({ length: 20 }, () => make({ intent: "try" })), context(), perDay)).toHaveLength(perDay);
  });
});

describe("anniversary place", () => {
  const year = new Date("2025-12-28T09:00:00Z"), halfYear = new Date("2026-06-28T09:00:00Z");
  const busy = () => Array.from({ length: 10 }, () => make({ intent: "try" }));
  const codes = (items: RevisitItem[], perDay = 5) => selectRevisit(items, context(), perDay).map(({ reason }) => reason.code);
  it.each([3, 5, 7])("keeps one of %i places for an anniversary, however many stronger reasons there are", perDay => {
    expect(codes([...busy(), make({ createdAt: halfYear })], perDay)).toEqual([...Array(perDay - 1).fill("try_unopened"), "saved_six_months_ago"]);
    expect(codes(busy(), perDay)).toEqual(Array(perDay).fill("try_unopened"));
  });
  it("is one place only, and one year comes before six months", () => {
    expect(codes([...busy(), make({ createdAt: halfYear }), make({ createdAt: year }), make({ createdAt: year })])).toEqual([...Array(4).fill("try_unopened"), "saved_one_year_ago"]);
    expect(codes([make({ createdAt: halfYear }), make({ createdAt: year })])).toEqual(["saved_one_year_ago", "saved_six_months_ago"]);
  });
  it("gives the anniversary as the reason for an item that also has a stronger one, and lists it once", () => {
    expect(codes([make({ intent: "try", createdAt: year })])).toEqual(["saved_one_year_ago"]);
  });
  it("skips items that are resting, done or archived", () => {
    for (const fields of [{ lastRevisitShownAt: ago(1) }, { revisitDoneAt: ago(9) }, { archivedAt: ago(9) }]) expect(codes([make({ createdAt: year, ...fields })])).toEqual([]);
  });
  it("counts towards the two of a type", () => {
    const items = [make({ createdAt: year, type: "note" }), ...Array.from({ length: 3 }, () => make({ intent: "try", type: "note" })), make({ intent: "learn" }), make({ intent: "learn" })];
    expect(codes(items, 4)).toEqual(["try_unopened", "learn_unopened", "learn_unopened", "saved_one_year_ago"]);
    expect(codes(items)).toEqual(["try_unopened", "try_unopened", "learn_unopened", "learn_unopened", "saved_one_year_ago"]);
  });
});

describe("calendar", () => {
  it("accepts IANA names only", () => {
    for (const zone of ["Asia/Kolkata", "America/New_York", "UTC"]) expect(isTimeZone(zone)).toBe(true);
    for (const zone of ["", "Mars/Olympus", "+05:30", "Asia/Kolkata; drop"]) expect(isTimeZone(zone)).toBe(false);
  });
  it("puts one moment on different dates in different zones", () => {
    const at = new Date("2026-12-28T20:00:00Z");
    expect(["Asia/Kolkata", "UTC", "Pacific/Pago_Pago", null, "Not/AZone"].map(zone => localCalendar(zone)(at))).toEqual(["2026-12-29", "2026-12-28", "2026-12-28", "2026-12-28", "2026-12-28"]);
    // 01:30 on the 29th in India is the anniversary there, but not yet in UTC.
    const item = make({ createdAt: new Date("2025-12-28T20:00:00Z") }), late = new Date("2026-12-28T10:00:00Z");
    expect(scoreItem(item, context([], "Asia/Kolkata", late))).toBeNull(); expect(scoreItem(item, context([], "UTC", late))?.reason.code).toBe("saved_one_year_ago");
  });
  it("finds the next local midnight, across clock changes and skipped midnights", () => {
    const start = (at: string, zone: string) => nextDayStart(new Date(at), localCalendar(zone)).toISOString();
    expect(start("2026-12-28T09:00:00Z", "UTC")).toBe("2026-12-29T00:00:00.000Z");
    expect(start("2026-12-28T00:00:00Z", "UTC")).toBe("2026-12-29T00:00:00.000Z");
    expect(start("2026-12-28T18:29:59Z", "Asia/Kolkata")).toBe("2026-12-28T18:30:00.000Z");
    expect(start("2026-03-08T06:00:00Z", "America/New_York")).toBe("2026-03-09T04:00:00.000Z"); // A 23-hour day.
    expect(start("2026-11-01T05:00:00Z", "America/New_York")).toBe("2026-11-02T05:00:00.000Z"); // A 25-hour day.
    expect(start("2026-09-05T12:00:00Z", "America/Santiago")).toBe("2026-09-06T04:00:00.000Z"); // Midnight is skipped; the day starts at 01:00.
  });
  it("adds days and months, ending on the last day of shorter months", () => {
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28"); expect(addMonths("2025-08-31", 6)).toBe("2026-02-28");
    expect(addMonths("2024-02-29", 12)).toBe("2025-02-28"); expect(addMonths("2025-12-31", 6)).toBe("2026-06-30"); expect(addMonths("2025-07-15", 6)).toBe("2026-01-15");
  });
});
