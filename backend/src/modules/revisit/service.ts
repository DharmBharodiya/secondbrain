import type { Types } from "mongoose";
import { ContentModel, RevisitDayModel, StarModel, UserModel } from "../../db.js";
import type { EchoesResponse } from "../../shared/echoes.js";
import type { RevisitEntry, RevisitToday } from "../../shared/revisit.js";
import { displayTitle } from "../../shared/urls.js";
import { toCitedItem } from "../ask/conversations.js";
import { readEchoes } from "../echoes/service.js";
import { localCalendar, nextDayStart } from "./calendar.js";
import { RECENT_MS, selectRevisit, type RecentItem, type RevisitItem } from "./selection.js";
import { revisitSettings, revisitSettingsProjection } from "./settings.js";

// Each one costs a similarity search, so a very busy few days are cut off at the latest items.
const MAX_RECENT_ITEMS = 20;
const TITLE_MAX = 80;
const isDuplicateKey = (error: unknown) => typeof error === "object" && error !== null && "code" in error && error.code === 11000;

type ReadEchoes = (userId: Types.ObjectId, contentId: Types.ObjectId) => Promise<EchoesResponse | null>;
export function createRevisitService({ readEchoes, now = () => new Date() }: { readEchoes: ReadEchoes; now?: () => Date }) {
  /** For each item similar to something just saved or opened, the latest item it is similar to. */
  async function relatedToRecent(userId: Types.ObjectId, at: Date) {
    const since = { $gte: new Date(at.getTime() - RECENT_MS), $lte: at };
    const rows = await ContentModel.find({ userId, archivedAt: null, $or: [{ createdAt: since }, { lastOpenedAt: since }] })
      .select("title link meta.title createdAt lastOpenedAt").lean();
    const recent = rows.map(row => {
      const opened = row.lastOpenedAt, saved = row.createdAt ?? row._id.getTimestamp();
      const event = opened && opened > saved ? { event: "opened" as const, at: opened } : { event: "saved" as const, at: saved };
      const title = displayTitle({ title: row.title ?? null, link: row.link ?? null, meta: { title: row.meta?.title ?? null } });
      return { _id: row._id, id: row._id.toString(), title: [...title].slice(0, TITLE_MAX).join(""), ...event };
    }).sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? -1 : 1)).slice(0, MAX_RECENT_ITEMS);
    const echoes = await Promise.all(recent.map(item => readEchoes(userId, item._id)));
    const related = new Map<string, RecentItem>();
    recent.forEach(({ id, title, event, at }, index) => {
      for (const echo of echoes[index]?.echoes ?? []) if (!related.has(echo.item.id)) related.set(echo.item.id, { id, title, event, at });
    });
    return related;
  }

  async function chooseEntries(userId: Types.ObjectId, at: Date, timeZone: string | null, perDay: number) {
    const due = (before: Date) => [null, { $lte: before }];
    const [rows, stars, related] = await Promise.all([
      // The same conditions as isCandidate(), applied early so that resting items are never loaded.
      ContentModel.find({ userId, archivedAt: null, revisitDoneAt: null, $and: [
        { $or: due(at).map(nextRevisitAt => ({ nextRevisitAt })) },
        { $or: due(new Date(at.getTime() - RECENT_MS)).map(lastRevisitShownAt => ({ lastRevisitShownAt })) },
      ] }).select("type link intent createdAt lastOpenedAt archivedAt revisitDoneAt nextRevisitAt lastRevisitShownAt revisitSnoozeCount").lean(),
      StarModel.find({ userId }).select("contentId").lean(),
      relatedToRecent(userId, at),
    ]);
    const starred = new Set(stars.map(star => String(star.contentId)));
    const stored = new Map(rows.map(row => [row._id.toString(), row]));
    const items = rows.map((row): RevisitItem => ({
      id: row._id.toString(), type: row.type ?? "default", link: row.link ?? null, intent: row.intent ?? null,
      starred: starred.has(row._id.toString()), createdAt: row.createdAt ?? row._id.getTimestamp(), lastOpenedAt: row.lastOpenedAt ?? null,
      archivedAt: row.archivedAt ?? null, revisitDoneAt: row.revisitDoneAt ?? null,
      nextRevisitAt: row.nextRevisitAt ?? null, lastRevisitShownAt: row.lastRevisitShownAt ?? null,
    }));
    return selectRevisit(items, { now: at, toLocalDate: localCalendar(timeZone), related }, perDay).map(({ item, reason }) => {
      const row = stored.get(item.id)!;
      return {
        contentId: row._id, reasonCode: reason.code, reasonText: reason.text, relatedId: reason.relatedId ?? null,
        before: { revisitSnoozeCount: row.revisitSnoozeCount ?? null, nextRevisitAt: row.nextRevisitAt ?? null },
      };
    });
  }

  async function findOrCreateDay(userId: Types.ObjectId, date: string, at: Date, timeZone: string | null, perDay: number) {
    const existing = await RevisitDayModel.findOne({ userId, date }).lean();
    if (existing) return existing;
    const entries = await chooseEntries(userId, at, timeZone, perDay);
    try { await RevisitDayModel.create({ userId, date, entries, createdAt: at }); }
    catch (error) {
      if (!isDuplicateKey(error)) throw error;
      // Another request made today's list first, so that one counts.
      return (await RevisitDayModel.findOne({ userId, date }).lean())!;
    }
    // Being shown is not an edit, so updatedAt stays unchanged.
    await ContentModel.updateMany({ userId, _id: { $in: entries.map(entry => entry.contentId) } }, { $set: { lastRevisitShownAt: at } }, { timestamps: false });
    return (await RevisitDayModel.findOne({ userId, date }).lean())!;
  }

  /** Null if the user no longer exists. */
  return async function readToday(userId: Types.ObjectId): Promise<RevisitToday | null> {
    const user = await UserModel.findById(userId).select(revisitSettingsProjection).lean();
    if (!user) return null;
    const { revisitEnabled, revisitPerDay, timeZone } = revisitSettings(user);
    const at = now(), toLocalDate = localCalendar(timeZone), date = toLocalDate(at);
    const nextListAt = nextDayStart(at, toLocalDate).toISOString();
    if (!revisitEnabled) return { enabled: false, date, entries: [], remaining: 0, nextListAt };
    const day = await findOrCreateDay(userId, date, at, timeZone, revisitPerDay);
    // The owner filter applies again here, whatever the stored list says.
    const rows = await ContentModel.find({ userId, _id: { $in: day.entries.map(entry => entry.contentId) } })
      .select("title type link imageUrl meta lastOpenedAt archivedAt").lean();
    const items = new Map(rows.map(row => [row._id.toString(), row]));
    const entries = day.entries.flatMap((entry): RevisitEntry[] => {
      const item = items.get(entry.contentId.toString());
      return item ? [{
        item: toCitedItem(item), reasonCode: entry.reasonCode, reason: entry.reasonText, action: entry.action ?? null,
        opened: !!item.lastOpenedAt && item.lastOpenedAt >= day.createdAt,
      }] : [];
    });
    return { enabled: true, date, entries, remaining: entries.filter(entry => !entry.action).length, nextListAt };
  };
}
export const readRevisitToday = createRevisitService({ readEchoes });

/** Removes a deleted item from stored lists, and its title from the reasons that name it. */
export async function forgetInRevisit(userId: Types.ObjectId, contentId: Types.ObjectId) {
  await RevisitDayModel.updateMany({ userId, "entries.contentId": contentId }, { $pull: { entries: { contentId } } });
  await RevisitDayModel.updateMany({ userId, "entries.relatedId": contentId },
    { $set: { "entries.$[entry].reasonText": "Related to something you saved recently", "entries.$[entry].relatedId": null } },
    { arrayFilters: [{ "entry.relatedId": contentId }] });
}
