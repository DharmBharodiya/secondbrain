import type { Page } from "@playwright/test";
import type { BoardState, CommentItem, ContentItem, ContentPage, PublicBoard, UserResult } from "../src/api/types";
import type { AskConversationSummary, AskResponse, CitedItem } from "../../backend/src/shared/ask";
import type { EchoesResponse } from "../../backend/src/shared/echoes";
import type { RevisitActionResult, RevisitToday } from "../../backend/src/shared/revisit";

const createdAt = "2026-01-15T10:00:00.000Z";
const item = (id: string, values: Partial<ContentItem>): ContentItem => ({
  _id: id, title: `Item ${id}`, type: "note", link: "", notes: "", tags: [], imageUrl: "", createdAt, updatedAt: createdAt, sharing: "private", ...values,
});
// Only kinds that are drawn without loading a third-party embed.
export const items: ContentItem[] = [
  item("1", { title: "A note about light", notes: "Morning light is softer.", intent: "learn", why: "for my photography course", tags: [{ _id: "t1", title: "photo" }], inInbox: true }),
  item("2", { title: "An article", type: "article", link: "https://example.com/article", sharing: "public", matchReasons: ["title"], meta: { siteName: "Example", description: "A short description.", author: "Someone" } }),
  item("3", { title: "Less, but better", type: "quote", archivedAt: createdAt }),
];
const cited = ({ _id, title, type, link }: ContentItem): CitedItem => ({ id: _id, displayTitle: title, type, thumbnail: "", siteName: "", link });

const user: UserResult = { user: { _id: "u1", username: "Owner", sharedQuote: "Things I like", aiFeaturesEnabled: true, revisitEnabled: true, revisitPerDay: 3, timeZone: "UTC" } };
const page: ContentPage = { contents: items, nextCursor: null, starredIds: ["1"] };
const board: BoardState = { enabled: true, path: "/brain/board" };
const publicBoard: PublicBoard = { content: items, shareQuote: { username: "Owner", sharedQuote: "Things I like" } };
const comments: CommentItem[] = [{ _id: "c1", comment: "Nice board", userId: "someone", shareId: "board", createdAt }];
const revisit: RevisitToday = {
  enabled: true, date: "2026-02-01", remaining: 2, nextListAt: "2099-01-01T00:00:00.000Z",
  entries: items.slice(0, 2).map(entry => ({ item: cited(entry), reasonCode: "not_opened_lately", reason: "You have not opened this lately.", action: null, opened: false })),
};
const letGo: RevisitActionResult = { message: "Moved out of your Library.", onPublicBoard: true };
const answer: AskResponse = {
  answer: "Morning light is softer [1], and `less` is better [2].", confidence: "partial", conversationId: "conversation",
  citations: [{ n: 1, item: cited(items[0]!), quote: "Morning light is softer." }, { n: 2, item: { ...cited(items[2]!), archived: true } }],
};
const conversations: AskConversationSummary[] = [{ id: "conversation", title: "What did I save about light?", createdAt, updatedAt: createdAt }];

const echoes: EchoesResponse = { status: "ready", echoes: [{ item: cited(items[1]!), similarity: "related", reason: "Similar topic" }] };

const responses: Record<string, unknown> = {
  "GET /user": user,
  "GET /content": page,
  "GET /content/search": { searchResults: items, nextCursor: null, starredIds: ["1"], mode: "lexical" },
  "GET /content/inbox/count": { count: 4 },
  "GET /star": { starredPosts: [{ contentId: items[0] }], nextCursor: null },
  "GET /brain/share": board,
  "GET /brain/board": publicBoard,
  "GET /comments/board": { message: "", comments },
  "GET /revisit/today": revisit,
  "POST /revisit/1/letgo": letGo,
  "POST /ask": answer,
  "GET /ask/conversations": { conversations },
};

/** Answers every API request and blocks every other host. Returns the requests that had no answer, which should stay empty. */
export async function mockApi(page: Page) {
  const unexpected: string[] = [];
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname !== "127.0.0.1") { unexpected.push(request.url()); return route.abort(); }
    if (!url.pathname.startsWith("/api/v1/")) return route.continue();
    const path = url.pathname.replace("/api/v1", ""), key = `${request.method()} ${path}`;
    if (key in responses) return route.fulfill({ json: responses[key] });
    if (/^POST \/content\/\d\/opened$/.test(key)) return route.fulfill({ json: { message: "", lastOpenedAt: createdAt, openCount: 1 } });
    if (/^GET \/content\/\d\/echoes$/.test(key)) return route.fulfill({ json: echoes });
    if (/^GET \/content\/\d$/.test(key)) return route.fulfill({ json: { content: items.find(({ _id }) => path.endsWith(_id)) } });
    unexpected.push(key);
    return route.fulfill({ status: 500, json: { error: { code: "not_mocked", message: key } } });
  });
  return unexpected;
}
