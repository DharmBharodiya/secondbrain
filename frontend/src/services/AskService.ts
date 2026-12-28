import { request } from "../api/client";
import type { ContentItem, MessageResult } from "../api/types";
import type { AskConversation, AskConversationSummary, AskResponse } from "../../../backend/src/shared/ask";

export function AskQuestion(token: string, body: { question: string; conversationId?: string }, signal?: AbortSignal) {
  return request<AskResponse>("/ask", { token, method: "POST", body: JSON.stringify(body), signal });
}
export async function ListConversations(token: string, signal?: AbortSignal) {
  return (await request<{ conversations: AskConversationSummary[] }>("/ask/conversations", { token, signal })).conversations ?? [];
}
export async function GetConversation(token: string, id: string, signal?: AbortSignal) {
  return (await request<{ conversation: AskConversation }>(`/ask/conversations/${id}`, { token, signal })).conversation;
}
export function DeleteConversation(token: string, id: string) {
  // keepalive lets it finish when the page is being closed.
  return request<MessageResult>(`/ask/conversations/${id}`, { token, method: "DELETE", keepalive: true });
}
export async function GetContentItem(token: string, id: string) {
  return (await request<{ content: ContentItem }>(`/content/${id}`, { token })).content;
}
