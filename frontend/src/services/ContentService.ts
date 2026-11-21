import { request } from "../api/client";
import type { ContentItem, PublicBoard, CommentItem, MessageResult, SharingResponse, BoardState } from "../api/types";
interface UpdateContentProps { title?: string; link?: string; type?: string; notes?: string; tags?: string[] }
export async function FetchContentService(token: string) {
  return (await request<{ contents: ContentItem[] }>("/content", { token })).contents;
}
export async function UploadContentService({ token, formData }: { token: string; formData: FormData }) {
  return (await request<MessageResult>("/content", { token, method: "POST", body: formData })).message;
}
export async function UpdateContentService(contentId: string, token: string, data: UpdateContentProps) {
  const filteredData: UpdateContentProps = {};
  if (data.title?.trim()) filteredData.title = data.title.trim();
  if (data.link?.trim()) filteredData.link = data.link.trim();
  if (data.type?.trim()) filteredData.type = data.type.trim();
  if (data.notes?.trim()) filteredData.notes = data.notes.trim();
  if (data.tags && data.tags.length > 0) filteredData.tags = data.tags;
  return (await request<MessageResult>("/content/" + contentId, { token, method: "PUT", body: JSON.stringify(filteredData) })).message || "Content updated successfully";
}
export async function DeleteContentService({ token, contentId }: { token: string; contentId: string }) {
  return (await request<MessageResult>("/content/" + contentId, { token, method: "DELETE" })).message;
}
export function SetSharedBrainService({ token, shareValue }: { token: string; shareValue: boolean }) {
  return request<SharingResponse>("/brain/share", { token, method: "POST", body: JSON.stringify({ share: shareValue }) });
}
export function GetSharedContent(shareId: string | undefined) { return request<PublicBoard>("/brain/" + shareId); }
export async function StarContent(contentId: string, token: string) {
  return (await request<MessageResult>("/star/" + contentId, { token, method: "POST" })).message;
}
export async function GetStarredContent(token: string) {
  const data = await request<{ starredPosts: { contentId: ContentItem<string[]> }[] }>("/star", { token });
  return data.starredPosts.map(post => post.contentId);
}
export function UpdateUsername(newUsername: string, token: string) {
  return request<MessageResult>("/user", { token, method: "PUT", body: JSON.stringify({ username: newUsername }) });
}
export function ChatWithAI(token: string, question: string, signal?: AbortSignal) {
  return request<{ answer: string }>("/chat-ai", { token, method: "POST", body: JSON.stringify({ question }), signal });
}
export async function MakeContentPublic(token: string, contentId: string) {
  return (await request<{ message: "public" | "private" }>("/brain/make-public", { token, method: "POST", body: JSON.stringify({ contentId }) })).message;
}
export function postComment(token: string, shareId: string, comment: string) {
  return request<MessageResult>("/comments/" + shareId, { token, method: "POST", body: JSON.stringify({ comment }) });
}
export function fetchComments(token: string, shareId: string) {
  return request<MessageResult & { comments: CommentItem[] }>("/comments/" + shareId, { token });
}
export function UpdatePassword(token: string, oldPassword: string, newPassword: string) {
  return request<MessageResult & { token: string }>("/password", { token, method: "PUT", body: JSON.stringify({ oldPassword, newPassword }) });
}
export function UpdateSharedQuote(token: string, sharedQuote: string) {
  return request<MessageResult>("/user/quote", { token, method: "PUT", body: JSON.stringify({ sharedQuote }) });
}

export function GetSharingState(token: string) { return request<BoardState>("/brain/share", { token }); }
