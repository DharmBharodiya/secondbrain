import type { Intent } from "../lib/intents";
import type { PublicTrailSummary } from "../../../backend/src/shared/trails";
import type { RevisitSettings } from "../../../backend/src/shared/revisit";
export type ContentType = "youtube" | "twitter" | "instagram" | "article" | "spotify" | "note" | "quote" | "default" | "pinterest" | "image";
export interface Tag { _id: string; title: string }
export interface ContentMeta {
  title?: string; description?: string; siteName?: string; author?: string; thumbnailUrl?: string; publishedAt?: string;
}
export interface ContentItem {
  _id: string; title: string; type: ContentType;
  link: string; notes: string; tags: Tag[]; imageUrl: string; createdAt: string; updatedAt: string;
  sharing: "public" | "private";
  canonicalUrl?: string; provider?: string; meta?: ContentMeta;
  enrichment?: { status: "pending" | "done" | "failed" | "skipped" };
  // Owner-only: absent on public boards.
  intent?: Intent | null; why?: string | null; lastOpenedAt?: string | null; openCount?: number; inInbox?: boolean; archivedAt?: string | null;
  palette?: { hex: string; weight: number }[]; // Largest first. Empty until the colors are known.
  sourceUrl?: string | null; sourceKind?: "pasted-image" | null; imageWidth?: number | null; imageHeight?: number | null;
  matchReasons?: string[]; // Search results only.
}
export interface MessageResult { message: string }
/** How a link would be saved. `reason` says why something that looks like an image will be a link. */
export interface ImageCheck { isImage: boolean; url: string | null; reason: string | null; matches: ContentItem[] }
export interface ContentPage { contents: ContentItem[]; nextCursor: string | null; starredIds?: string[]; mode?: "hybrid" | "lexical" }
export interface UserSummary { _id: string; username: string; sharedQuote?: string; aiFeaturesEnabled?: boolean; revisitEnabled?: boolean; revisitPerDay?: RevisitSettings["revisitPerDay"]; timeZone?: string | null }
export interface UserResult { user: UserSummary | null }
// An API from before Trails sends no list of them.
export interface PublicBoard { content: ContentItem[]; shareQuote: Pick<UserSummary, "username" | "sharedQuote">; trails?: PublicTrailSummary[] }
export interface PublicTrail { title: string; description: string; username: string; steps: { item: ContentItem; note: string }[] }
export interface CommentItem { _id: string; comment: string; userId: string; shareId: string; createdAt: string }
export interface BoardState { enabled: boolean; path: string | null }
export type SharingResponse = BoardState & MessageResult;
export interface ArchiveExport {
  schemaVersion: 1; exportedAt: string;
  profile: { username: string; sharedQuote: string; aiFeaturesEnabled: boolean } & RevisitSettings;
  contents: ContentItem[]; starredItemIds: string[]; board: BoardState;
}
