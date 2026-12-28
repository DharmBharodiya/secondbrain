import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { RevisitAction, RevisitSettings, RevisitToday } from "../../../backend/src/shared/revisit";
import { contentItems, contentKeys, invalidateContent, patchContent, type ContentData } from "../api/contentCache";
import type { UserResult } from "../api/types";
import { UserFetchService } from "../services/AuthService";
import { MakeContentPublic } from "../services/ContentService";
import { DecideRevisit, GetRevisitToday, RestoreContent, UpdateRevisitSettings } from "../services/RevisitService";

const revisitKey = (token: string) => ["revisit", token];
function patchSettings(client: QueryClient, token: string, settings: Partial<RevisitSettings>) {
  client.setQueryData<UserResult>(["user", token], current => current?.user ? { ...current, user: { ...current.user, ...settings } } : current);
}
// Runs before the list is requested, because the user's day decides which list that is.
async function reportTimeZone(client: QueryClient, token: string) {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const profile = await client.ensureQueryData<UserResult>({ queryKey: ["user", token], queryFn: () => UserFetchService(token) });
  if (!timeZone || !profile.user || profile.user.timeZone === timeZone) return;
  await UpdateRevisitSettings(token, { timeZone });
  patchSettings(client, token, { timeZone });
}

export const useRevisitToday = (token: string) => {
  const client = useQueryClient();
  return useQuery({
    queryKey: revisitKey(token),
    queryFn: async ({ signal }) => {
      // Without it the server uses the last known zone, which is better than no list.
      await reportTimeZone(client, token).catch(() => {});
      return GetRevisitToday(token, signal);
    },
    enabled: !!token,
    // A page left open gets the new list soon after the day changes. Asking at least hourly covers sleep and a wrong clock.
    refetchInterval: ({ state: { data } }) => data?.nextListAt ? Math.min(3600000, Math.max(60000, Date.parse(data.nextListAt) - Date.now() + 1000)) : false,
  });
};

function setAction(client: QueryClient, token: string, contentId: string, action: RevisitAction | null) {
  client.setQueryData<RevisitToday>(revisitKey(token), today => {
    if (!today) return today;
    const entries = today.entries.map(entry => entry.item.id === contentId ? { ...entry, action } : entry);
    return { ...today, entries, remaining: entries.filter(entry => !entry.action).length };
  });
}
export const useDecideRevisit = () => {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ["revisitDecision"],
    mutationFn: ({ token, contentId, action }: { token: string; contentId: string; action: RevisitAction | "undo" }) => DecideRevisit(token, contentId, action),
    onMutate: async ({ token, contentId, action }) => {
      await client.cancelQueries({ queryKey: revisitKey(token) });
      const before = client.getQueryData<RevisitToday>(revisitKey(token))?.entries.find(entry => entry.item.id === contentId)?.action ?? null;
      setAction(client, token, contentId, action === "undo" ? null : action);
      return { before };
    },
    // Restore only this item, keeping decisions made at the same time.
    onError: (_error, { token, contentId }, context) => setAction(client, token, contentId, context?.before ?? null),
    onSettled: (_data, _error, { token, action }, context) => {
      if (client.isMutating({ mutationKey: ["revisitDecision"] }) === 1) void client.invalidateQueries({ queryKey: revisitKey(token) });
      if (action !== "letgo" && context?.before !== "letgo") return;
      // Archiving moves the item in or out of every other list.
      void invalidateContent(client, token);
      void client.invalidateQueries({ queryKey: ["echoes", token] });
    },
  });
};

// The endpoint switches between public and private. If the item was already private, for example because it was changed
// in another tab, the first call would publish it, so that is put right at once.
async function makePrivate(token: string, contentId: string) {
  if (await MakeContentPublic(token, contentId) === "private") return;
  if (await MakeContentPublic(token, contentId) !== "private") throw new Error("Unable to make this item private.");
}
export const useMakePrivate = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, contentId }: { token: string; contentId: string }) => makePrivate(token, contentId),
    onMutate: async ({ token, contentId }) => {
      await Promise.all(contentKeys.map(key => client.cancelQueries({ queryKey: [key, token] })));
      const before = contentKeys.flatMap(key => client.getQueriesData<ContentData>({ queryKey: [key, token] }))
        .flatMap(([, data]) => contentItems(data)).find(item => item._id === contentId)?.sharing;
      patchContent(client, token, contentId, { sharing: "private" });
      return { before };
    },
    onError: (_error, { token, contentId }, context) => { if (context?.before) patchContent(client, token, contentId, { sharing: context.before }); },
    onSettled: (_data, _error, { token }) => { void invalidateContent(client, token); },
  });
};

export const useRestoreContent = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, contentId }: { token: string; contentId: string }) => RestoreContent(token, contentId),
    onSuccess: (_result, { token, contentId }) => {
      patchContent(client, token, contentId, { archivedAt: null });
      void invalidateContent(client, token);
      void client.invalidateQueries({ queryKey: ["echoes", token] });
    },
  });
};

export const useUpdateRevisitSettings = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, settings }: { token: string; settings: Partial<RevisitSettings> }) => UpdateRevisitSettings(token, settings),
    onSuccess: (_result, { token, settings }) => {
      patchSettings(client, token, settings);
      void client.invalidateQueries({ queryKey: revisitKey(token) });
    },
    // The setting may have been saved even if the request failed, so show what the server has.
    onError: (_error, { token }) => client.invalidateQueries({ queryKey: ["user", token] }),
  });
};
