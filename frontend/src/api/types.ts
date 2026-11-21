export type ContentType = "youtube" | "twitter" | "instagram" | "article" | "spotify" | "note" | "quote" | "default" | "pinterest" | "image";
export interface Tag { _id: string; title: string }
export interface ContentItem<T = Tag[]> {
  _id: string; userId: string; title: string; type: ContentType;
  link: string; notes: string; tags: T; imageUrl: string; createdAt: string;
  sharing: "public" | "private";
}
export interface MessageResult { message: string }
export interface UserSummary { _id: string; username: string; sharedQuote?: string }
export interface UserResult { user: UserSummary | null }
export interface PublicBoard { content: ContentItem<string[]>[]; shareQuote: Pick<UserSummary, "username" | "sharedQuote"> }
export interface CommentItem { _id: string; comment: string; userId: string; shareId: string; createdAt: string }
export interface BoardState { enabled: boolean; path: string | null }
export type SharingResponse = BoardState & MessageResult;
