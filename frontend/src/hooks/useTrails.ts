import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useState, useSyncExternalStore } from "react";
import { TRAIL_STEPS_MAX, type Trail, type TrailVisibility } from "../../../backend/src/shared/trails";
import { invalidateContent } from "../api/contentCache";
import { ApiError } from "../api/client";
import { TrailDraftStore } from "../api/trailDraft";
import type { ContentItem } from "../api/types";
import { CreateTrail, DeleteTrail, GetPublicTrail, GetTrail, GetTrails, SaveTrailSteps, SetTrailVisibility, UpdateTrail } from "../services/TrailService";

const trailKey = (token: string, id: string) => ["trail", token, id];
/** Stores a trail the API just returned, and refreshes what else shows it. */
async function putTrail(client: QueryClient, token: string, trail: Trail) {
  // A request that started before the change would bring the old version back.
  await client.cancelQueries({ queryKey: trailKey(token, trail.id) });
  client.setQueryData(trailKey(token, trail.id), trail);
  for (const queryKey of [["trails", token], ["publicTrail"], ["sharedContent"]]) void client.invalidateQueries({ queryKey });
}

export const useTrails = (token: string) => useQuery({
  queryKey: ["trails", token], queryFn: ({ signal }) => GetTrails(token, signal), enabled: !!token,
});
export const useTrail = (token: string, id: string) => useQuery({
  queryKey: trailKey(token, id), queryFn: ({ signal }) => GetTrail(token, id, signal), enabled: !!token,
});
export const useCreateTrail = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, title }: { token: string; title: string }) => CreateTrail(token, { title }),
    onSuccess: (trail, { token }) => putTrail(client, token, trail),
  });
};
export const useDeleteTrail = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, id }: { token: string; id: string }) => DeleteTrail(token, id),
    onSuccess: (_result, { token, id }) => {
      client.removeQueries({ queryKey: trailKey(token, id) });
      for (const queryKey of [["trails", token], ["publicTrail"], ["sharedContent"]]) void client.invalidateQueries({ queryKey });
    },
  });
};
export const useSetTrailVisibility = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, id, visibility, makePublic }: { token: string; id: string; visibility: TrailVisibility; makePublic?: string[] }) => SetTrailVisibility(token, id, visibility, makePublic),
    onSuccess: async (trail, { token, makePublic }) => {
      await putTrail(client, token, trail);
      if (makePublic?.length) void invalidateContent(client, token);
    },
    // An item may have become private elsewhere, so show what the server has.
    onError: (_error, { token, id }) => { void client.invalidateQueries({ queryKey: trailKey(token, id) }); },
  });
};

export interface AddResult { trail: Trail; added: boolean }
/** Adds an item at the end of a trail, or starts a new trail with it. */
export const useAddToTrail = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ token, item, target }: { token: string; item: ContentItem; target: { id: string } | { title: string } }): Promise<AddResult> => {
      const step = { contentId: item._id, note: "" };
      if ("title" in target) return { trail: await CreateTrail(token, { title: target.title, steps: [step] }), added: true };
      const trail = await GetTrail(token, target.id);
      if (trail.steps.some(({ contentId }) => contentId === item._id)) return { trail, added: false };
      if (trail.steps.length >= TRAIL_STEPS_MAX) throw new Error(`${trail.title} already has ${TRAIL_STEPS_MAX} items, the most a trail can hold.`);
      return { trail: await SaveTrailSteps(token, trail.id, [...trail.steps.map(({ contentId, note }) => ({ contentId, note })), step]), added: true };
    },
    onSuccess: ({ trail }, { token }) => putTrail(client, token, trail),
  });
};

// A private or unknown trail stays that way, so only other failures are worth another try.
export const usePublicTrail = (slug: string) => useQuery({
  queryKey: ["publicTrail", slug], queryFn: ({ signal }) => GetPublicTrail(slug, signal),
  retry: (failures, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failures < 3,
});

/** The editor's working copy of a trail, saved as it changes. */
export function useTrailDraft(token: string, trail: Trail) {
  const client = useQueryClient();
  const [store] = useState(() => new TrailDraftStore(trail, {
    saveDetails: fields => UpdateTrail(token, trail.id, fields),
    saveSteps: steps => SaveTrailSteps(token, trail.id, steps),
    onSaved: saved => putTrail(client, token, saved),
  }));
  const state = useSyncExternalStore(store.subscribe, store.getState);
  useEffect(() => { store.adopt(trail); }, [store, trail]);
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => { if (store.unsaved) { event.preventDefault(); void store.flush(); } };
    window.addEventListener("beforeunload", leave);
    return () => { window.removeEventListener("beforeunload", leave); void store.flush(); };
  }, [store]);
  return { store, ...state };
}
