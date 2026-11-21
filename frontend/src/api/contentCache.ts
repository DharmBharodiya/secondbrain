import type { QueryClient } from "@tanstack/react-query";
import type { ContentItem } from "./types";

export function patchContent(client: QueryClient, token: string, id: string,
  patch: Partial<Omit<ContentItem, "tags">>) {
  client.setQueryData<ContentItem[]>(["userContent", token], items => items?.map(item => item._id === id ? { ...item, ...patch } : item));
  client.setQueryData<ContentItem<string[]>[]>(["starredContent", token], items => items?.map(item => item._id === id ? { ...item, ...patch } : item));
}
export function invalidateContent(client: QueryClient, token: string) {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["userContent", token] }),
    client.invalidateQueries({ queryKey: ["starredContent", token] }),
    client.invalidateQueries({ queryKey: ["sharedContent"] }),
  ]);
}
