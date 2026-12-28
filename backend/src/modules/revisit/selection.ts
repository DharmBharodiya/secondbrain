import type { RevisitReason } from "../../shared/revisit.js";
import { addMonths, DAY_MS, daysBetween, type LocalCalendar } from "./calendar.js";

// The rules and weights below are explained in docs/REVISIT.md. Keep the two in step.
export const UNOPENED_DAYS = 7;
export const QUIET_DAYS = 60;
/** How long an item rests after being shown, and how recent a save or open must be to bring up related items. */
export const RECENT_MS = 3 * DAY_MS;
export const MAX_PER_GROUP = 2;
/** A varied list shorter than this is filled up without regard to variety. */
export const MIN_LISTED = 3;
const AGE_BONUS = 0.1, AGE_BONUS_DAYS = 365;

export interface RevisitItem {
  id: string; type: string; link: string | null; intent: string | null; starred: boolean;
  createdAt: Date; lastOpenedAt: Date | null;
  archivedAt: Date | null; revisitDoneAt: Date | null; nextRevisitAt: Date | null; lastRevisitShownAt: Date | null;
}
/** The recently saved or opened item that another item is related to. */
export interface RecentItem { id: string; title: string; event: "saved" | "opened"; at: Date }
export interface RevisitContext { now: Date; toLocalDate: LocalCalendar; related: ReadonlyMap<string, RecentItem> }
export interface Reason { code: RevisitReason; text: string; relatedId?: string }
export interface Selected { item: RevisitItem; reason: Reason; score: number }

export function isCandidate(item: RevisitItem, now: Date) {
  return !item.archivedAt && !item.revisitDoneAt
    && (!item.nextRevisitAt || item.nextRevisitAt <= now)
    && (!item.lastRevisitShownAt || item.lastRevisitShownAt.getTime() <= now.getTime() - RECENT_MS);
}

export function formatAgo(days: number) {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < QUIET_DAYS) return `${days} days ago`;
  if (days < 365) return `${Math.round(days / 30.44)} months ago`;
  return days < 730 ? "over a year ago" : `over ${Math.floor(days / 365)} years ago`;
}

interface Facts { item: RevisitItem; today: string; savedOn: string; age: number; context: RevisitContext }
interface Rule { code: RevisitReason; weight: number; explain: (facts: Facts) => Omit<Reason, "code"> | null }
const waiting = ({ item, age }: Facts) => !item.lastOpenedAt && age >= UNOPENED_DAYS;
const intended = (intent: string) => (facts: Facts) => facts.item.intent === intent && waiting(facts)
  ? { text: `You saved this to ${intent} ${formatAgo(facts.age)} and haven't opened it` } : null;
const anniversary = (months: number, words: string) => ({ savedOn, today }: Facts) =>
  addMonths(savedOn, months) === today ? { text: `You saved this ${words} ago today` } : null;

// Highest weight first: an item that fits several rules gets the first.
export const rules: readonly Rule[] = [
  { code: "try_unopened", weight: 1, explain: intended("try") },
  { code: "learn_unopened", weight: 0.9, explain: intended("learn") },
  { code: "starred_unopened", weight: 0.8, explain: facts => facts.item.starred && waiting(facts)
    ? { text: `You starred this but haven't opened it since you saved it ${formatAgo(facts.age)}` } : null },
  { code: "related_recent", weight: 0.7, explain: ({ item, today, context: { now, toLocalDate, related } }) => {
    const recent = related.get(item.id);
    // Something just saved or opened is still fresh in mind, so it does not need bringing back.
    const lastSeen = Math.max(item.createdAt.getTime(), item.lastOpenedAt?.getTime() ?? 0);
    if (!recent || lastSeen >= now.getTime() - RECENT_MS) return null;
    return { text: `Related to "${recent.title}", which you ${recent.event} ${formatAgo(daysBetween(toLocalDate(recent.at), today))}`, relatedId: recent.id };
  } },
  { code: "saved_one_year_ago", weight: 0.6, explain: anniversary(12, "one year") },
  { code: "saved_six_months_ago", weight: 0.55, explain: anniversary(6, "six months") },
  { code: "not_opened_lately", weight: 0.5, explain: ({ item, age, today, context: { toLocalDate } }) => {
    if (item.intent !== "reference" && item.intent !== "inspiration") return null;
    const unopened = item.lastOpenedAt ? daysBetween(toLocalDate(item.lastOpenedAt), today) : age;
    if (unopened < QUIET_DAYS) return null;
    const saved = `You saved this ${item.intent === "reference" ? "as a reference" : "for inspiration"}`;
    return { text: item.lastOpenedAt ? `${saved} and last opened it ${formatAgo(unopened)}` : `${saved} ${formatAgo(age)} and haven't opened it` };
  } },
];

const anniversaryRules = rules.filter(({ code }) => code === "saved_one_year_ago" || code === "saved_six_months_ago");

/** At most 10% extra, which is less than the gap to the next rule. It only orders items with the same reason. */
export const ageFactor = (days: number) => 1 + AGE_BONUS * Math.min(Math.max(days, 0), AGE_BONUS_DAYS) / AGE_BONUS_DAYS;

/** Null when nothing about the item gives a reason to bring it back today. */
export function scoreItem(item: RevisitItem, context: RevisitContext, from = rules): Selected | null {
  const today = context.toLocalDate(context.now), savedOn = context.toLocalDate(item.createdAt);
  const facts = { item, today, savedOn, age: daysBetween(savedOn, today), context };
  for (const { code, weight, explain } of from) {
    const reason = explain(facts);
    if (reason) return { item, reason: { code, ...reason }, score: weight * ageFactor(facts.age) };
  }
  return null;
}

function groupsOf({ type, link }: RevisitItem) {
  const site = link && URL.canParse(link) ? new URL(link).hostname.replace(/^www\./, "") : "";
  return [`type:${type}`, ...(site ? [`site:${site}`] : [])];
}
// The ID settles ties, so the same library always gives the same list.
const byScore = (a: Selected, b: Selected) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1);
export function selectRevisit(items: RevisitItem[], context: RevisitContext, perDay: number) {
  const candidates = items.filter(item => isCandidate(item, context.now));
  // An anniversary lasts one day, so the best one has a place of its own, even if the item also has a stronger reason.
  const [anniversary] = candidates.flatMap(item => scoreItem(item, context, anniversaryRules) ?? []).sort(byScore);
  const ranked = candidates.filter(item => item !== anniversary?.item).flatMap(item => scoreItem(item, context) ?? []).sort(byScore);
  const used = new Map<string, number>(), selected: Selected[] = [];
  for (const candidate of anniversary ? [anniversary, ...ranked] : ranked) {
    if (selected.length === perDay) break;
    const groups = groupsOf(candidate.item);
    if (groups.some(group => (used.get(group) ?? 0) >= MAX_PER_GROUP)) continue;
    for (const group of groups) used.set(group, (used.get(group) ?? 0) + 1);
    selected.push(candidate);
  }
  // Variety is a preference: a library of one kind still gets a full list.
  if (selected.length < Math.min(MIN_LISTED, perDay)) {
    selected.push(...ranked.filter(candidate => !selected.includes(candidate)).slice(0, perDay - selected.length));
  }
  return selected.sort(byScore);
}
