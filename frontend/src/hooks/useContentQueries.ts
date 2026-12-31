import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { createEnrichmentInterval } from "../api/enrichmentPolling";
import { isRateLimited } from "../api/queryClient";
import type { PublicBoard, UserResult } from "../api/types";
import type { Intent } from "../lib/intents";
import type { LoginInput, SignupInput } from "../services/AuthService";
import type { PageOptions, UpdateContentProps } from "../services/ContentService";
import type { ContentItem, ContentType } from "../api/types";
import { patchContent, invalidateContent, contentData, contentItems, mapContent, removeContent, contentKeys, type ContentData } from "../api/contentCache";
import { forgetEchoesOf } from "../api/echoes";
import { updateProfile } from "../api/profileCache";
import { detectType } from "../lib/content";
import {
  LoginService,
  SignupService,
  UserFetchService,
} from "../services/AuthService";
import {
  DeleteContentService,
  FetchContentService,
  LookupContentService,
  LookupImageService,
  CheckImageService,
  InboxCountService,
  OpenContentService,
  TriageContentService,
  GetSharedContent,
  GetStarredContent,
  SetSharedBrainService,
  GetSharingState,
  StarContent,
  UpdateContentService,
  UpdateUsername,
  UploadContentService,
  SetVisibility,
  UpdateSharedQuote,
  UpdateAiFeatures,
  RefreshPreview,
} from "../services/ContentService";

//hook for fetching user information
export const useFetchUser = (token: string) => {
  return useQuery({
    queryKey: ["user", token],
    queryFn: () => UserFetchService(token),
    enabled: !!token, //only run if token exists
  });
};

export const useLogin = () => {
  return useMutation({
    mutationFn: (params: LoginInput) => LoginService(params),
  });
};

export const useSignup = () => {
  return useMutation({
    mutationFn: (params: SignupInput) => SignupService(params),
  });
};

export const useFetchStarredContent = (token: string, type?: string, poll = true) => {
  const refetchInterval = useMemo(() => createEnrichmentInterval<ContentData>(contentItems, poll), [poll]);
  return useInfiniteQuery({
  queryKey: type && type !== "all" ? ["starredContent", token, type] : ["starredContent", token],
  initialPageParam: null as string | null,
  queryFn: ({ pageParam, signal }) => GetStarredContent(token, { cursor: pageParam, type, signal }),
  getNextPageParam: page => page.nextCursor ?? undefined,
  select: contentItems,
  enabled: !!token,
  refetchInterval,
}); };

export const useFetchUserContent = (token: string, type?: string, poll = true, intent: Intent | null = null, archived = false, color: string | null = null) => {
  const refetchInterval = useMemo(() => createEnrichmentInterval<ContentData>(contentItems, poll), [poll]);
  return useInfiniteQuery({
  queryKey: ["userContent", token, ...(type && type !== "all" ? [type] : []), ...(intent ? [{ intent }] : []), ...(archived ? [{ view: "archived" }] : []), ...(color ? [{ color }] : [])],
  initialPageParam: null as string | null,
  queryFn: ({ pageParam, signal }) => FetchContentService(token, { cursor: pageParam, type, intent, color, ...(archived ? { view: "archived" } : {}), signal }),
  getNextPageParam: page => page.nextCursor ?? undefined,
  select: contentItems,
  enabled: !!token,
  refetchInterval,
}); };
export const useSearchContent = (token: string, search: string, type?: string, starred = false, poll = true, intent: Intent | null = null, color: string | null = null) => {
  const refetchInterval = useMemo(() => createEnrichmentInterval<ContentData>(contentItems, poll), [poll]);
  return useInfiniteQuery({
  queryKey: ["contentSearch", token, { search, type, starred, ...(intent ? { intent } : {}), ...(color ? { color } : {}) }],
  initialPageParam: null as string | null,
  queryFn: ({ pageParam, signal }) => FetchContentService(token, { cursor: pageParam, search, type, starred, intent, color, signal } satisfies PageOptions),
  getNextPageParam: page => page.nextCursor ?? undefined,
  select: contentItems,
  enabled: !!token && !!search,
  // Polling for link previews must not keep sending searches after the limit is reached.
  refetchInterval: query => isRateLimited(query.state.error) ? false : refetchInterval(query),
}); };

export const useInboxContent = (token: string, enabled: boolean) => {
  const refetchInterval = useMemo(() => createEnrichmentInterval<ContentData>(contentItems), []);
  return useInfiniteQuery({
    queryKey: ["inboxContent", token],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => FetchContentService(token, { cursor: pageParam, view: "inbox", signal }),
    getNextPageParam: page => page.nextCursor ?? undefined,
    select: contentItems,
    enabled: !!token && enabled,
    refetchInterval,
  });
};

// Last opened first. Kept under a content key so edits and deletions elsewhere apply to it.
export const useRecentContent = (token: string) => useQuery({
  queryKey: ["userContent", token, { view: "recent" }],
  queryFn: async ({ signal }): Promise<ContentData> => ({ pages: [await FetchContentService(token, { view: "recent", limit: 5, signal })], pageParams: [null] }),
  select: contentItems, enabled: !!token, staleTime: 0,
});

// Changing the query aborts the request for the previous one.
export const usePaletteSearch = (token: string, search: string, color: string | null = null) => useQuery({
  queryKey: ["contentSearch", token, { palette: search, ...(color ? { color } : {}) }],
  queryFn: async ({ signal }): Promise<ContentData> => ({ pages: [await FetchContentService(token, { search, color, limit: 8, signal })], pageParams: [null] }),
  enabled: !!token && !!(search || color), refetchOnWindowFocus: false,
});

export const useInboxCount = (token: string) => useQuery({
  queryKey: ["inboxCount", token], queryFn: ({ signal }) => InboxCountService(token, signal), enabled: !!token,
});

// Best effort: a failed open record must never interrupt reading, so callers ignore errors.
export const useMarkOpened = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, contentId }: { token: string; contentId: string }) => OpenContentService(token, contentId),
    onSuccess: ({ lastOpenedAt, openCount }, { token, contentId }) => {
      patchContent(client, token, contentId, { lastOpenedAt, openCount, inInbox: false });
      void client.invalidateQueries({ queryKey: ["revisit", token] });
      void client.invalidateQueries({ queryKey: ["inboxContent", token] });
      void client.invalidateQueries({ queryKey: ["inboxCount", token] });
    },
  });
};

// Takes an item out of the Inbox, either by choosing an intent or by marking it as seen.
export const useTriageContent = () => {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ["inboxTriage"],
    mutationFn: ({ token, contentId, intent }: { token: string; contentId: string; intent?: Intent }) =>
      intent ? UpdateContentService(contentId, token, { intent }) : TriageContentService(token, contentId),
    onMutate: async ({ token, contentId, intent }) => {
      await Promise.all([...contentKeys, "inboxCount"].map(key => client.cancelQueries({ queryKey: [key, token] })));
      const inbox = client.getQueryData<ContentData>(["inboxContent", token]);
      const page = inbox?.pages.findIndex(page => page.contents.some(item => item._id === contentId)) ?? -1;
      const index = inbox?.pages[page]?.contents.findIndex(item => item._id === contentId) ?? -1;
      const item = inbox?.pages[page]?.contents[index];
      patchContent(client, token, contentId, { inInbox: false, ...(intent ? { intent } : {}) });
      if (item) client.setQueryData<number>(["inboxCount", token], count => count && count - 1);
      return { item, page, index };
    },
    onError: (_error, { token, contentId }, context) => {
      const item = context?.item;
      if (!item) return;
      // Put back only this item, preserving other items triaged at the same time.
      patchContent(client, token, contentId, { inInbox: true, intent: item.intent ?? null });
      client.setQueryData<ContentData>(["inboxContent", token], current => current && ({ ...current, pages: current.pages.map((page, number) => {
        if (number !== Math.min(context.page, current.pages.length - 1) || page.contents.some(other => other._id === contentId)) return page;
        const contents = [...page.contents];
        contents.splice(Math.min(context.index, contents.length), 0, item);
        return { ...page, contents };
      }) }));
      client.setQueryData<number>(["inboxCount", token], count => count === undefined ? count : count + 1);
    },
    onSettled: (_data, _error, { token }) => {
      // Do not hold the caller's result back while lists refresh.
      if (client.isMutating({ mutationKey: ["inboxTriage"] }) === 1) void invalidateContent(client, token);
    },
  });
};

// Advisory only: a slow or failed lookup must never get in the way of saving.
const useSettled = (link: string) => {
  const [settled, setSettled] = useState("");
  useEffect(() => { const timer = setTimeout(() => setSettled(link), 400); return () => clearTimeout(timer); }, [link]);
  return !!link && settled === link;
};
export const useContentLookup = (token: string | null | undefined, link: string) => {
  const enabled = useSettled(link) && !!token;
  const { data } = useQuery({
    queryKey: ["contentLookup", token, link],
    queryFn: ({ signal }) => LookupContentService(token!, link, signal),
    enabled, retry: false, staleTime: 0, gcTime: 0, refetchOnWindowFocus: false,
  });
  return enabled ? data?.[0] : undefined;
};

// Asks the server how a link would be saved. Also advisory: the server decides again when the link is saved.
export const useImageCheck = (token: string | null | undefined, link: string, type: "image" | undefined) => {
  // The pages of the known sites are never images, so nothing is asked about them.
  const enabled = useSettled(link) && !!token && (type === "image" || detectType(link) === "article");
  const { data, isFetching } = useQuery({
    queryKey: ["imageCheck", token, link, type ?? null],
    queryFn: ({ signal }) => CheckImageService(token!, link, type, signal),
    enabled, retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false,
  });
  return { check: enabled ? data : undefined, checking: enabled && isFetching };
};
// Pasted image data has no address, so it is recognized by its content.
export const usePastedImageLookup = (token: string | null | undefined, file: File | null) => useQuery({
  queryKey: ["contentLookup", token, { name: file?.name, size: file?.size, modified: file?.lastModified }],
  queryFn: async ({ signal }) => {
    const digest = await crypto.subtle.digest("SHA-256", await file!.arrayBuffer());
    return LookupImageService(token!, [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join(""), signal);
  },
  enabled: !!token && !!file, retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false,
}).data?.[0];

// An item opened from a lookup may not be on any loaded page. Keeping it under a content key
// lets the existing cache patches, removals and invalidation apply to it.
export const useOpenedContent = (token: string, item: ContentItem | undefined) => {
  const client = useQueryClient();
  const refetchInterval = useMemo(() => createEnrichmentInterval<ContentData>(contentItems), []);
  const queryKey = ["contentSearch", token, { opened: item?._id ?? null }];
  return useQuery({
    queryKey,
    queryFn: async ({ signal }): Promise<ContentData> => {
      const link = contentItems(client.getQueryData<ContentData>(queryKey))[0]?.link;
      const fresh = link ? (await LookupContentService(token, link, signal)).find(match => match._id === item?._id) : undefined;
      return fresh ? contentData([fresh]) : client.getQueryData<ContentData>(queryKey) ?? contentData([]);
    },
    initialData: item ? contentData([item]) : undefined,
    select: contentItems, enabled: !!token && !!item, staleTime: Infinity, gcTime: 0, refetchInterval,
  });
};

export const useRefreshPreview = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, contentId }: { token: string; contentId: string }) => RefreshPreview(token, contentId),
    onSuccess: (_result, { token, contentId }) => {
      patchContent(client, token, contentId, { enrichment: { status: "pending" } });
      return invalidateContent(client, token);
    },
  });
};

interface UploadContentProps {
  token: string;
  formData: FormData;
}

export const useUploadNewContent = () => {
  return useMutation({
    mutationFn: (params: UploadContentProps) => UploadContentService(params),
  });
};

interface UpdateContentParams {
  contentId: string;
  token: string;
  data: UpdateContentProps;
}

export const useUpdateContent = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: UpdateContentParams) =>
      UpdateContentService(params.contentId, params.token, params.data),
    onSuccess: (_result, params) => {
      const patch: Partial<Omit<ContentItem, "tags">> = {};
      if (params.data.title?.trim()) patch.title = params.data.title.trim();
      if (params.data.link !== undefined) patch.link = params.data.link?.trim() ?? "";
      if (params.data.notes !== undefined) patch.notes = params.data.notes?.trim() ?? "";
      if (params.data.type?.trim()) patch.type = params.data.type.trim() as ContentType;
      if (params.data.intent !== undefined) patch.intent = params.data.intent;
      if (params.data.why !== undefined) patch.why = params.data.why;
      if (params.data.intent || params.data.why) patch.inInbox = false;
      patchContent(client, params.token, params.contentId, patch);
      return invalidateContent(client, params.token);
    },
  });
};

export const useSetVisibility = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: { token: string; contentId: string; sharing: ContentItem["sharing"] }) => SetVisibility(params.token, params.contentId, params.sharing),
    onMutate: async ({ token, contentId, sharing }) => {
      await Promise.all(contentKeys.map(key => client.cancelQueries({ queryKey: [key, token] })));
      const previous = contentKeys.flatMap(key => client.getQueriesData<ContentData>({ queryKey: [key, token] }));
      const item = previous.flatMap(([, data]) => contentItems(data)).find(item => item._id === contentId);
      patchContent(client, token, contentId, { sharing });
      return { sharing: item?.sharing };
    },
    onError: (_error, { token, contentId }, previous) => {
      if (previous?.sharing) patchContent(client, token, contentId, { sharing: previous.sharing });
    },
    onSuccess: (sharing, params) => patchContent(client, params.token, params.contentId, { sharing }),
    onSettled: (_data, _error, params) => invalidateContent(client, params.token),
  });
};

interface DeleteContentProps {
  token: string;
  contentId: string;
}

export const useDeleteContent = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: DeleteContentProps) => DeleteContentService(params),
    onSuccess: (_result, { token, contentId }) => {
      removeContent(client, token, contentId);
      forgetEchoesOf(client, token, contentId);
      void client.invalidateQueries({ queryKey: ["revisit", token] });
      void invalidateContent(client, token);
    },
  });
};

type StarContent = {
  contentId: string;
  token: string;
};

export const useStarContent = () => {
  const client = useQueryClient();
  return useMutation({
    mutationKey: ["starToggle"],
    mutationFn: (params: StarContent) => StarContent(params.contentId, params.token),
    onMutate: async ({ token, contentId }) => {
      await Promise.all(contentKeys.map(key => client.cancelQueries({ queryKey: [key, token] })));
      const previous = contentKeys.flatMap(key => client.getQueriesData<ContentData>({ queryKey: [key, token] }));
      const content = previous.flatMap(([, data]) => contentItems(data)).find(item => item._id === contentId);
      const starred = previous.some(([key, data]) => key[0] === "starredContent"
        ? contentItems(data).some(item => item._id === contentId)
        : data?.pages.some(page => page.starredIds?.includes(contentId)));
      mapContent(client, token, (page, key, index) => {
        let contents = page.contents;
        if (key[0] === "starredContent") contents = starred ? contents.filter(item => item._id !== contentId)
          : content && index === 0 && !contents.some(item => item._id === contentId) && (key.length < 3 || key[2] === content.type) ? [content, ...contents] : contents;
        return { ...page, contents, starredIds: starred ? page.starredIds?.filter(id => id !== contentId) : [...(page.starredIds ?? []), contentId] };
      });
      return { previous };
    },
    onError: (_error, { token, contentId }, context) => {
      // Restore only this item's state, preserving concurrent toggles on other items.
      for (const [key, before] of context?.previous ?? []) {
        if (!client.getQueryState(key)) continue;
        client.setQueryData<ContentData>(key, current => current && ({ ...current, pages: current.pages.map((page, index) => {
          const original = before?.pages[index];
          const item = original?.contents.find(item => item._id === contentId);
          const contents = page.contents.filter(item => item._id !== contentId);
          if (item) contents.splice(Math.min(original!.contents.indexOf(item), contents.length), 0, item);
          const starredIds = (page.starredIds ?? []).filter(id => id !== contentId);
          if (original?.starredIds?.includes(contentId)) starredIds.push(contentId);
          return { ...page, contents, starredIds };
        }) }));
      }
      void token;
    },
    onSettled: (_data, _error, { token }) => {
      if (client.isMutating({ mutationKey: ["starToggle"] }) === 1) return invalidateContent(client, token);
    },
  });
};

type UsernameUpdate = {
  newUsername: string;
  token: string;
};

export const useUpdateUsername = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: UsernameUpdate) => UpdateUsername(params.newUsername, params.token),
    onSuccess: (_result, params) => updateProfile(client, params.token, { username: params.newUsername }),
  });
};

export const useUpdateSharedQuote = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: { token: string; sharedQuote: string }) => UpdateSharedQuote(params.token, params.sharedQuote),
    onSuccess: (_result, params) => updateProfile(client, params.token, { sharedQuote: params.sharedQuote }),
  });
};

export const useUpdateAiFeatures = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: { token: string; aiFeaturesEnabled: boolean }) => UpdateAiFeatures(params.token, params.aiFeaturesEnabled),
    onSuccess: (_result, { token, aiFeaturesEnabled }) => {
      client.setQueryData<UserResult>(["user", token], current => current?.user ? { ...current, user: { ...current.user, aiFeaturesEnabled } } : current);
      void client.invalidateQueries({ queryKey: ["contentSearch", token] });
      void client.invalidateQueries({ queryKey: ["echoes", token] });
    },
    // The setting may have been saved even if the request failed, so show what the server has.
    onError: (_error, { token }) => client.invalidateQueries({ queryKey: ["user", token] }),
  });
};

export const useShareBoard = (shareId: string | undefined) => {
  const refetchInterval = useMemo(() => createEnrichmentInterval<PublicBoard>(data => data?.content ?? []), []);
  return useQuery({
    queryKey: ["sharedContent", shareId],
    queryFn: () => GetSharedContent(shareId),
    refetchInterval,
  });
};

interface ShareContentProps {
  token: string;
  shareValue: boolean;
}

export const useSetSharedBoard = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: ShareContentProps) => SetSharedBrainService(params),
    onSuccess: (data, params) => { queryClient.setQueryData(["boardSharing", params.token], data); },
  });
};

export const useBoardSharing = (token: string) => useQuery({
  queryKey: ["boardSharing", token], queryFn: () => GetSharingState(token), enabled: !!token,
});
