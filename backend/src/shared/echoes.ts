// Shared with the frontend, so keep this file free of runtime dependencies.
import type { CitedItem } from "./ask.js";
export const MAX_ECHOES = 3;
export type EchoSimilarity = "close" | "related";
export interface Echo { item: CitedItem; similarity: EchoSimilarity; reason: string }
// "pending" means the item has no embedding yet, and "unavailable" that the user turned AI features off.
export interface EchoesResponse { status: "ready" | "pending" | "unavailable"; echoes: Echo[] }
