import type { Types } from "mongoose";
import { ContentModel, LinkModel, RevisitDayModel, UserModel } from "../../db.js";
import type { RevisitAction } from "../../shared/revisit.js";
import { countPublicTrailsWith } from "../trails/service.js";
import { addDays, DAY_MS, localCalendar } from "./calendar.js";

export const SNOOZE_DAYS = [3, 7, 14, 30] as const;
/** The wait grows with each "Later" and stays at the longest one. */
export const snoozeDays = (timesSnoozed: number) => SNOOZE_DAYS[Math.min(timesSnoozed, SNOOZE_DAYS.length - 1)]!;

/** An item's Revisit fields when the list was made. Listed items are never done or archived at that point. */
interface Before { revisitSnoozeCount?: number | null; nextRevisitAt?: Date | null }
// Worked out from the state before the list, not the current one, so repeating a request changes nothing
// and choosing another action replaces the first instead of adding to it.
export function fieldsAfter(action: RevisitAction | null, before: Before, at: Date) {
  const unchanged = { revisitDoneAt: null, archivedAt: null, nextRevisitAt: before.nextRevisitAt ?? null, revisitSnoozeCount: before.revisitSnoozeCount ?? null };
  if (action === "done") return { ...unchanged, revisitDoneAt: at };
  if (action === "letgo") return { ...unchanged, archivedAt: at };
  if (action !== "later") return unchanged;
  const count = before.revisitSnoozeCount ?? 0;
  return { ...unchanged, nextRevisitAt: new Date(at.getTime() + snoozeDays(count) * DAY_MS), revisitSnoozeCount: count + 1 };
}

/** Records a decision about a listed item, or takes it back when `action` is null. Null if it is not on the user's list. */
export async function decide(userId: Types.ObjectId, contentId: Types.ObjectId, action: RevisitAction | null, now = new Date()) {
  const user = await UserModel.findById(userId).select("timeZone").lean();
  if (!user) return null;
  // Yesterday's list still counts, for a page that was left open past midnight.
  const yesterday = addDays(localCalendar(user.timeZone)(now), -1);
  const day = await RevisitDayModel.findOne({ userId, "entries.contentId": contentId, date: { $gte: yesterday } }).sort({ date: -1 }).lean();
  const entry = day?.entries.find(entry => entry.contentId.equals(contentId));
  if (!day || !entry) return null;
  const snoozedDays = snoozeDays(entry.before?.revisitSnoozeCount ?? 0);
  if (!action && !entry.action) return { snoozedDays, onPublicBoard: false, publicTrailCount: 0 }; // Nothing to take back.
  const at = action && entry.action === action && entry.actedAt ? entry.actedAt : now;
  const content = await ContentModel.findOneAndUpdate({ _id: contentId, userId }, { $set: fieldsAfter(action, entry.before ?? {}, at) }, { timestamps: false }).select("sharing").lean();
  if (!content) return null;
  await RevisitDayModel.updateOne({ _id: day._id, "entries.contentId": contentId }, { $set: { "entries.$.action": action, "entries.$.actedAt": action && at } });
  if (action !== "letgo" || content.sharing !== "public") return { snoozedDays, onPublicBoard: false, publicTrailCount: 0 };
  const [board, publicTrailCount] = await Promise.all([LinkModel.exists({ userId, share: true }), countPublicTrailsWith(userId, contentId)]);
  return { snoozedDays, onPublicBoard: !!board, publicTrailCount };
}

/** False if the user has no such item. */
export async function restoreContent(owned: { _id: Types.ObjectId; userId: Types.ObjectId }) {
  return (await ContentModel.updateOne(owned, { $set: { archivedAt: null } }, { timestamps: false })).matchedCount === 1;
}
