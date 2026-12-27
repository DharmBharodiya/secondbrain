import type { ContentItem } from "./types";
// One window per pending item in a mounted visible query. Poll responses must not restart
// a deadline, and an item stuck in pending must not block polling for newer ones.
export function createEnrichmentInterval<T>(items: (data: T | undefined) => ContentItem[], enabled = true) {
  const startedAt = new Map<string, number>();
  return (query: { state: { data: T | undefined } }): 3000 | false => {
    const pending = new Set(enabled ? items(query.state.data).filter(item => item.enrichment?.status === "pending").map(item => item._id) : []);
    for (const id of startedAt.keys()) if (!pending.has(id)) startedAt.delete(id);
    const now = Date.now();
    for (const id of pending) if (!startedAt.has(id)) startedAt.set(id, now);
    return [...startedAt.values()].some(started => now - started < 60000) ? 3000 : false;
  };
}
