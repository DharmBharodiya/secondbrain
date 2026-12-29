// The Ask API contract. Shared with the frontend, so keep this file free of runtime dependencies.
export const NOT_FOUND_ANSWER = "I couldn't find this in your saved items.";
export type AskConfidence = "high" | "partial" | "none";
/** `archived` is present only on items the user let go in Revisit. */
export interface CitedItem { id: string; displayTitle: string; type: string; thumbnail: string; siteName: string; link: string; archived?: true }
/** `n` matches the [n] markers in the answer. `item` is null once the item has been deleted. */
export interface AskCitation { n: number; item: CitedItem | null; quote?: string }
export interface AskResponse { answer: string; citations: AskCitation[]; confidence: AskConfidence; conversationId: string }
export interface AskMessage { role: "user" | "assistant"; content: string; citations: AskCitation[]; confidence?: AskConfidence }
export interface AskConversationSummary { id: string; title: string; createdAt: string; updatedAt: string }
export interface AskConversation extends AskConversationSummary { messages: AskMessage[] }
