import type { Page } from "@playwright/test";
import type { BoardState, CommentItem, ContentItem, ContentPage, ImageCheck, PublicBoard, PublicTrail, UserResult } from "../src/api/types";
import type { AskConversationSummary, AskResponse, CitedItem } from "../../backend/src/shared/ask";
import type { EchoesResponse } from "../../backend/src/shared/echoes";
import type { RevisitActionResult, RevisitToday } from "../../backend/src/shared/revisit";
import type { CreatedToken, TokenSummary } from "../../backend/src/shared/tokens";
import type { Trail, TrailSummary } from "../../backend/src/shared/trails";

const createdAt = "2026-01-15T10:00:00.000Z";
const item = (id: string, values: Partial<ContentItem>): ContentItem => ({
  _id: id, title: `Item ${id}`, type: "note", link: "", notes: "", tags: [], imageUrl: "", createdAt, updatedAt: createdAt, sharing: "private", ...values,
});
// Only kinds that are drawn without loading a third-party embed.
export const items: ContentItem[] = [
  item("1", { title: "A note about light", notes: "Morning light is softer.", intent: "learn", why: "for my photography course", tags: [{ _id: "t1", title: "photo" }], inInbox: true, sourceUrl: "https://example.com/light.jpg",
    // Includes colors that are hard to tell from a white, black or gray background.
    palette: [{ hex: "#ffffff", weight: 0.4 }, { hex: "#ff7a00", weight: 0.3 }, { hex: "#111111", weight: 0.2 }, { hex: "#e2e8f0", weight: 0.05 }] }),
  item("2", { title: "An article", type: "article", link: "https://example.com/article", sharing: "public", matchReasons: ["title"], meta: { siteName: "Example", description: "A short description.", author: "Someone" } }),
  item("3", { title: "Less, but better", type: "quote", archivedAt: createdAt }),
];
const cited = ({ _id, title, type, link }: ContentItem): CitedItem => ({ id: _id, displayTitle: title, type, thumbnail: "", siteName: "", link });

const user: UserResult = { user: { _id: "u1", username: "Owner", sharedQuote: "Things I like", aiFeaturesEnabled: true, revisitEnabled: true, revisitPerDay: 3, timeZone: "UTC" } };
const page: ContentPage = { contents: items, nextCursor: null, starredIds: ["1"] };
const board: BoardState = { enabled: true, path: "/brain/board" };
const publicBoard: PublicBoard = { content: items, shareQuote: { username: "Owner", sharedQuote: "Things I like" }, trails: [{ title: "Learning to see light", slug: "public-trail", stepCount: 3 }] };
const comments: CommentItem[] = [{ _id: "c1", comment: "Nice board", userId: "someone", shareId: "board", createdAt }];
const revisit: RevisitToday = {
  enabled: true, date: "2026-02-01", remaining: 2, nextListAt: "2099-01-01T00:00:00.000Z",
  entries: items.slice(0, 2).map(entry => ({ item: cited(entry), reasonCode: "not_opened_lately", reason: "You have not opened this lately.", action: null, opened: false })),
};
const letGo: RevisitActionResult = { message: "Moved out of your Library.", onPublicBoard: true, publicTrailCount: 2 };
const answer: AskResponse = {
  answer: "Morning light is softer [1], and `less` is better [2].", confidence: "partial", conversationId: "conversation",
  citations: [{ n: 1, item: cited(items[0]!), quote: "Morning light is softer." }, { n: 2, item: { ...cited(items[2]!), archived: true } }],
};
const conversations: AskConversationSummary[] = [{ id: "conversation", title: "What did I save about light?", createdAt, updatedAt: createdAt }];

const echoes: EchoesResponse = { status: "ready", echoes: [{ item: cited(items[1]!), similarity: "related", reason: "Similar topic" }] };

const markdown = "Start with **light**, then `shape`.\n\n> Look twice.\n\n- [A guide](https://example.com/guide)";
const summary = (id: string, title: string, visibility: TrailSummary["visibility"]): TrailSummary =>
  ({ id, title, visibility, slug: `${id}-trail`, stepCount: 3, createdAt, updatedAt: createdAt, publishedAt: visibility === "public" ? createdAt : null });
const trailOf = (trail: TrailSummary): Trail =>
  ({ ...trail, description: markdown, steps: items.map(entry => ({ contentId: entry._id, note: "Read this *slowly*.", sharing: entry.sharing, item: cited(entry) })) });
// The first is private and the second public. Both have private items.
const trails = [summary("one", "Learning to see light", "private"), summary("two", "Better photographs", "public")];
const publicTrail: PublicTrail = { title: "Learning to see light", description: markdown, username: "Owner", steps: items.map(entry => ({ item: { ...entry, sharing: "public" }, note: markdown })) };

const tokens: TokenSummary[] = [
  { id: "k1", name: "Claude Code", prefix: "arc_Ab3d", scopes: ["read", "write"], createdAt, lastUsedAt: createdAt, expiresAt: null },
  { id: "k2", name: "Old laptop", prefix: "arc_x9Yz", scopes: ["read"], createdAt, lastUsedAt: null, expiresAt: createdAt },
];
const createdToken: CreatedToken = { token: `arc_${"x".repeat(43)}`, details: { ...tokens[0]!, id: "k3", name: "Claude Desktop" } };

const imageCheck: ImageCheck = { isImage: true, url: "/media/orange-logo-96.webp", reason: null, matches: [] };

const responses: Record<string, unknown> = {
  "GET /user": user,
  "GET /content": page,
  "GET /content/search": { searchResults: items, nextCursor: null, starredIds: ["1"], mode: "lexical" },
  "GET /content/lookup": { matches: [] },
  "POST /content/check-image": imageCheck,
  "GET /content/inbox/count": { count: 4 },
  "GET /star": { starredPosts: [{ contentId: items[0] }], nextCursor: null },
  "GET /brain/share": board,
  "GET /brain/board": publicBoard,
  "GET /comments/board": { message: "", comments },
  "GET /revisit/today": revisit,
  "POST /revisit/1/letgo": letGo,
  "POST /ask": answer,
  "GET /ask/conversations": { conversations },
  "GET /tokens": { tokens },
  "POST /tokens": createdToken,
  "GET /trails": { trails },
  "GET /trails/one": { trail: trailOf(trails[0]!) },
  "GET /trails/two": { trail: trailOf(trails[1]!) },
  "GET /public/trails/public-trail": { trail: publicTrail },
};

/** Answers every API request and blocks every other host. Returns the requests that had no answer, which should stay empty. */
export async function mockApi(page: Page) {
  const unexpected: string[] = [];
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname !== "127.0.0.1") { unexpected.push(request.url()); return route.abort(); }
    if (!url.pathname.startsWith("/api/v1/")) return route.continue();
    const path = url.pathname.replace("/api/v1", ""), key = `${request.method()} ${path}`;
    if (key === "GET /public/trails/private-trail") return route.fulfill({ status: 403, json: { error: { code: "trail_private", message: "This trail is private." } } });
    if (key in responses) return route.fulfill({ json: responses[key] });
    if (/^POST \/content\/\d\/opened$/.test(key)) return route.fulfill({ json: { message: "", lastOpenedAt: createdAt, openCount: 1 } });
    if (/^GET \/content\/\d\/echoes$/.test(key)) return route.fulfill({ json: echoes });
    if (/^GET \/content\/\d$/.test(key)) return route.fulfill({ json: { content: items.find(({ _id }) => path.endsWith(_id)) } });
    unexpected.push(key);
    return route.fulfill({ status: 500, json: { error: { code: "not_mocked", message: key } } });
  });
  return unexpected;
}
