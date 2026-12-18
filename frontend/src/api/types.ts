export type ContentType = "youtube" | "twitter" | "instagram" | "article" | "spotify" | "note" | "quote" | "default" | "pinterest" | "image";
export interface Tag { _id: string; title: string }
export interface ContentItem {
  _id: string; title: string; type: ContentType;
  link: string; notes: string; tags: Tag[]; imageUrl: string; createdAt: string; updatedAt: string;
  sharing: "public" | "private";
}
export interface MessageResult { message: string }
export interface ContentPage { contents: ContentItem[]; nextCursor: string | null; starredIds?: string[] }
export interface UserSummary { _id: string; username: string; sharedQuote?: string }
export interface UserResult { user: UserSummary | null }
export interface PublicBoard { content: ContentItem[]; shareQuote: Pick<UserSummary, "username" | "sharedQuote"> }
export interface CommentItem { _id: string; comment: string; userId: string; shareId: string; createdAt: string }
export interface BoardState { enabled: boolean; path: string | null }
export type SharingResponse = BoardState & MessageResult;
export interface ArchiveExport {
  schemaVersion: 1; exportedAt: string;
  profile: { username: string; sharedQuote: string };
  contents: ContentItem[]; starredItemIds: string[]; board: BoardState;
}
