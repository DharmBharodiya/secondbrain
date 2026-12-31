import { request } from "../api/client";
import type { Intent } from "../lib/intents";
import type { ArchiveExport, ContentItem, ContentPage, ImageCheck, PublicBoard, CommentItem, MessageResult, SharingResponse, BoardState } from "../api/types";
export interface UpdateContentProps { title?: string; link?: string | null; type?: string; notes?: string | null; tags?: string[] | null; intent?: Intent | null; why?: string | null }
export interface PageOptions { cursor?: string | null; type?: string; intent?: Intent | null; color?: string | null; view?: "inbox" | "recent" | "archived"; limit?: number; search?: string; starred?: boolean; signal?: AbortSignal }
function pagePath(path: string, options: PageOptions) {
  const params = new URLSearchParams();
  if (options.cursor) params.set("cursor", options.cursor);
  if (options.type && options.type !== "all") params.set("type", options.type);
  if (options.intent) params.set("intent", options.intent);
  if (options.color) params.set("color", options.color);
  if (options.view) params.set("view", options.view);
  if (options.limit) params.set("limit", String(options.limit));
  if (options.search) { params.set("q", options.search); params.set("starred", String(!!options.starred)); }
  return path + (params.size ? "?" + params : "");
}
export async function FetchContentService(token: string, options: PageOptions = {}): Promise<ContentPage> {
  if (options.search) {
    const result = await request<{ searchResults: ContentItem[]; nextCursor: string | null; starredIds?: string[]; mode?: ContentPage["mode"] }>(pagePath("/content/search", options), { token, signal: options.signal });
    return { ...result, contents: result.searchResults };
  }
  return request<ContentPage>(pagePath("/content", options), { token, signal: options.signal });
}
export async function LookupContentService(token: string, url: string, signal?: AbortSignal) {
  return (await request<{ matches: ContentItem[] }>("/content/lookup?" + new URLSearchParams({ url }), { token, signal })).matches ?? [];
}
export async function LookupImageService(token: string, hash: string, signal?: AbortSignal) {
  return (await request<{ matches: ContentItem[] }>("/content/lookup?" + new URLSearchParams({ hash }), { token, signal })).matches ?? [];
}
export function CheckImageService(token: string, link: string, type: "image" | undefined, signal?: AbortSignal) {
  return request<ImageCheck>("/content/check-image", { token, method: "POST", body: JSON.stringify({ link, type }), signal });
}
export async function InboxCountService(token: string, signal?: AbortSignal) {
  return (await request<{ count: number }>("/content/inbox/count", { token, signal })).count ?? 0;
}
export function OpenContentService(token: string, contentId: string) {
  return request<MessageResult & { lastOpenedAt: string; openCount: number }>(`/content/${contentId}/opened`, { token, method: "POST" });
}
export async function TriageContentService(token: string, contentId: string) {
  return (await request<MessageResult>(`/content/${contentId}/triage`, { token, method: "POST" })).message;
}
export function UploadContentService({ token, formData }: { token: string; formData: FormData }) {
  return request<MessageResult & { contentId?: string; reason?: string }>("/content", { token, method: "POST", body: formData });
}
export async function UpdateContentService(contentId: string, token: string, data: UpdateContentProps) {
  return (await request<MessageResult>("/content/" + contentId, { token, method: "PUT", body: JSON.stringify(data) })).message || "Content updated successfully";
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
export async function GetStarredContent(token: string, options: PageOptions = {}): Promise<ContentPage> {
  const data = await request<{ starredPosts: { contentId: ContentItem }[]; nextCursor: string | null }>(pagePath("/star", options), { token, signal: options.signal });
  return { contents: data.starredPosts.map(post => post.contentId), nextCursor: data.nextCursor };
}
export function UpdateUsername(newUsername: string, token: string) {
  return request<MessageResult>("/user", { token, method: "PUT", body: JSON.stringify({ username: newUsername }) });
}
export async function SetVisibility(token: string, contentId: string, sharing: ContentItem["sharing"]) {
  return (await request<Pick<ContentItem, "sharing">>(`/content/${contentId}/visibility`, { token, method: "PUT", body: JSON.stringify({ sharing }) })).sharing;
}
export function postComment(token: string, shareId: string, comment: string) {
  return request<MessageResult>("/comments/" + shareId, { token, method: "POST", body: JSON.stringify({ comment }) });
}
export function fetchComments(token: string, shareId: string) {
  return request<MessageResult & { comments: CommentItem[] }>("/comments/" + shareId, { token });
}
export function UpdatePassword(token: string, oldPassword: string, newPassword: string) {
  return request<MessageResult & { token: string; appsDisconnected?: boolean }>("/password", { token, method: "PUT", body: JSON.stringify({ oldPassword, newPassword }) });
}
export function UpdateSharedQuote(token: string, sharedQuote: string) {
  return request<MessageResult>("/user/quote", { token, method: "PUT", body: JSON.stringify({ sharedQuote }) });
}

export function UpdateAiFeatures(token: string, aiFeaturesEnabled: boolean) {
  return request<MessageResult>("/user/ai-features", { token, method: "PUT", body: JSON.stringify({ aiFeaturesEnabled }) });
}

export function GetSharingState(token: string) { return request<BoardState>("/brain/share", { token }); }
export function ExportData(token: string) { return request<ArchiveExport>("/export", { token }); }
export function RefreshPreview(token: string, contentId: string) {
  return request<MessageResult>(`/content/${contentId}/enrich`, { token, method: "POST" });
}
