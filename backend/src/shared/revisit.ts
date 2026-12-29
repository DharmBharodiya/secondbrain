// The Revisit API contract. Shared with the frontend, so keep this file free of runtime dependencies.
import type { CitedItem } from "./ask.js";
export const revisitSizes = [3, 5, 7] as const;
export type RevisitSize = typeof revisitSizes[number];
export const DEFAULT_REVISIT_SIZE: RevisitSize = 5;
export const revisitActions = ["done", "later", "letgo"] as const;
export type RevisitAction = typeof revisitActions[number];
// In priority order. The rules are described in docs/REVISIT.md.
export const revisitReasons = ["try_unopened", "learn_unopened", "starred_unopened", "related_recent", "saved_one_year_ago", "saved_six_months_ago", "not_opened_lately"] as const;
export type RevisitReason = typeof revisitReasons[number];
export interface RevisitSettings { revisitEnabled: boolean; revisitPerDay: RevisitSize; timeZone: string | null }
/** `action` is null while the item still waits for a decision. `opened` means it was opened since the list was made. */
export interface RevisitEntry { item: CitedItem; reasonCode: RevisitReason; reason: string; action: RevisitAction | null; opened: boolean }
/** `date` is the user's local day, and `nextListAt` the moment their next one starts. */
export interface RevisitToday { enabled: boolean; date: string; entries: RevisitEntry[]; remaining: number; nextListAt: string }
/** `onPublicBoard` is present only when an item that was let go can still be seen there: it is public and board sharing is on.
 *  `publicTrailCount` is present only when such an item is in at least one public trail, whether or not the board is shared. */
export interface RevisitActionResult { message: string; onPublicBoard?: true; publicTrailCount?: number }
