import { Bookmark, FlaskConical, GraduationCap, Send, Sparkles, type LucideIcon } from "lucide-react";
import { intents, WHY_MAX, type Intent } from "../../../backend/src/shared/intents";
export { intents, WHY_MAX, type Intent };
export const intentDetails: Record<Intent, { label: string; Icon: LucideIcon }> = {
  learn: { label: "To learn", Icon: GraduationCap },
  try: { label: "To try", Icon: FlaskConical },
  inspiration: { label: "Inspiration", Icon: Sparkles },
  reference: { label: "Reference", Icon: Bookmark },
  share: { label: "To share", Icon: Send },
};
export interface IntentValue { intent: Intent | null; why: string }
// Send only what changed: setting an intent or why also takes the item out of the Inbox.
export function intentChanges(before: { intent?: Intent | null; why?: string | null }, after: IntentValue) {
  const why = after.why.trim() || null;
  return {
    ...(after.intent !== (before.intent ?? null) ? { intent: after.intent } : {}),
    ...(why !== (before.why ?? null) ? { why } : {}),
  };
}
