// The Trails API contract. Shared with the frontend, so keep this file free of runtime dependencies.
import type { CitedItem } from "./ask.js";
export const TRAIL_TITLE_MAX = 100;
export const TRAIL_DESCRIPTION_MAX = 2000;
export const TRAIL_NOTE_MAX = 1000;
export const TRAIL_STEPS_MAX = 50;
export const trailVisibilities = ["private", "public"] as const;
export type TrailVisibility = typeof trailVisibilities[number];
export interface TrailSummary {
  id: string; title: string; slug: string; visibility: TrailVisibility; stepCount: number;
  createdAt: string; updatedAt: string; publishedAt: string | null;
}
export interface TrailStep { contentId: string; note: string; item: CitedItem; sharing: "public" | "private" }
export interface Trail extends TrailSummary { description: string; steps: TrailStep[] }
export type TrailStepInput = Pick<TrailStep, "contentId" | "note">;
/** Listed in the `private_items` error, which is sent instead of publishing. */
export interface PrivateItem { id: string; displayTitle: string }
/** Counts only the steps a visitor can see. */
export interface PublicTrailSummary { title: string; slug: string; stepCount: number }
