import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import type { ContentItem, ContentPage } from "./types";

export type ContentData = InfiniteData<ContentPage, string | null>;
export const contentKeys = ["userContent", "starredContent", "contentSearch", "inboxContent"];
export function contentData(items: ContentItem[]): ContentData {
  return { pages: [{ contents: items, nextCursor: null }], pageParams: [null] };
}
export function contentItems(data: ContentData | undefined): ContentItem[] {
  return data?.pages.flatMap(page => page.contents) ?? [];
}
export function mapContent(client: QueryClient, token: string, transform: (page: ContentPage, key: readonly unknown[], index: number) => ContentPage) {
  for (const prefix of contentKeys) for (const [key, data] of client.getQueriesData<ContentData>({ queryKey: [prefix, token] })) {
    if (data) client.setQueryData(key, { ...data, pages: data.pages.map((page, index) => transform(page, key, index)) });
  }
}
export function patchContent(client: QueryClient, token: string, id: string, patch: Partial<Omit<ContentItem, "tags">>) {
  mapContent(client, token, (page, key) => {
    const contents = page.contents.map(item => item._id === id ? { ...item, ...patch } : item);
    return { ...page, contents: key[0] === "inboxContent" ? contents.filter(item => item.inInbox !== false) : contents };
  });
}
export function removeContent(client: QueryClient, token: string, id: string) {
  mapContent(client, token, page => ({ ...page, contents: page.contents.filter(item => item._id !== id), starredIds: page.starredIds?.filter(value => value !== id) }));
}
export function invalidateContent(client: QueryClient, token: string) {
  return Promise.all([...contentKeys.map(key => client.invalidateQueries({ queryKey: [key, token] })), client.invalidateQueries({ queryKey: ["inboxCount", token] }), client.invalidateQueries({ queryKey: ["sharedContent"] }),
    // Trails show the titles and visibility of the items in them.
    ...[["trails", token], ["trail", token], ["publicTrail"]].map(queryKey => client.invalidateQueries({ queryKey }))]);
}
