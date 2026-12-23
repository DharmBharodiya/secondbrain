import type { ContentItem } from "./types";
// One window per mounted visible query. Poll responses must not restart its deadline.
export function createEnrichmentInterval<T>(items: (data: T | undefined) => ContentItem[], enabled = true) {
  let startedAt: number | undefined;
  return (query: { state: { data: T | undefined } }): 3000 | false => {
    if (!enabled || !items(query.state.data).some(item => item.enrichment?.status === "pending")) { startedAt = undefined; return false; }
    startedAt ??= Date.now();
    return Date.now() - startedAt < 60000 ? 3000 : false;
  };
}
