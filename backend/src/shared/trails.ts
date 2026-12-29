// The Trails API contract. Shared with the frontend, so keep this file free of runtime dependencies.
import type { CitedItem } from "./ask.js";
export const TRAIL_TITLE_MAX = 100;
export const TRAIL_DESCRIPTION_MAX = 2000;
export const TRAIL_NOTE_MAX = 1000;
export const TRAIL_STEPS_MAX = 50;
export const trailVisibilities = ["private", "public"] as const;
export type TrailVisibility = typeof trailVisibilities[number];
