// Shared with the frontend, so keep this file free of runtime dependencies.
export const intents = ["learn", "try", "inspiration", "reference", "share"] as const;
export type Intent = typeof intents[number];
export const intentLabels: Record<Intent, string> = { learn: "To learn", try: "To try", inspiration: "Inspiration", reference: "Reference", share: "To share" };
export const WHY_MAX = 140;
