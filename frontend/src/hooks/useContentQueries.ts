import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { LoginInput } from "../services/AuthService";
import type { ContentItem, ContentType } from "../api/types";
import { patchContent, invalidateContent } from "../api/contentCache";
import { updateProfile } from "../api/profileCache";
import {
  LoginService,
  SignupService,
  UserFetchService,
} from "../services/AuthService";
import {
  DeleteContentService,
  FetchContentService,
  GetSharedContent,
  GetStarredContent,
  SetSharedBrainService,
  GetSharingState,
  StarContent,
  UpdateContentService,
  UpdateUsername,
  UploadContentService,
  MakeContentPublic,
  UpdateSharedQuote,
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

type SignUpProps = {
  username: string;
  password: string;
  sharedQuote: string;
};

export const useSignup = () => {
  return useMutation({
    mutationFn: (params: SignUpProps) => SignupService(params),
  });
};

export const useFetchStarredContent = (token: string) => {
  return useQuery({
    queryKey: ["starredContent", token],
    queryFn: () => GetStarredContent(token),
    enabled: !!token,
  });
};

export const useFetchUserContent = (token: string) => {
  return useQuery({
    queryKey: ["userContent", token],
    queryFn: () => FetchContentService(token),
    enabled: !!token,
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

interface UpdateContentProps {
  title?: string;
  link?: string;
  type?: string;
  notes?: string;
  tags?: string[];
}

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
      if (params.data.link?.trim()) patch.link = params.data.link.trim();
      if (params.data.notes?.trim()) patch.notes = params.data.notes.trim();
      if (params.data.type?.trim()) patch.type = params.data.type.trim() as ContentType;
      patchContent(client, params.token, params.contentId, patch);
      return invalidateContent(client, params.token);
    },
  });
};

export const useToggleVisibility = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (params: { token: string; contentId: string }) => MakeContentPublic(params.token, params.contentId),
    onMutate: async ({ token, contentId }) => {
      await Promise.all([client.cancelQueries({ queryKey: ["userContent", token] }), client.cancelQueries({ queryKey: ["starredContent", token] })]);
      const library = client.getQueryData<ContentItem[]>(["userContent", token]);
      const stars = client.getQueryData<ContentItem<string[]>[]>(["starredContent", token]);
      const item = library?.find(item => item._id === contentId) ?? stars?.find(item => item._id === contentId);
      if (item) patchContent(client, token, contentId, { sharing: item.sharing === "public" ? "private" : "public" });
      return { library, stars };
    },
    onError: (_error, { token }, previous) => {
      if (previous?.library) client.setQueryData(["userContent", token], previous.library);
      if (previous?.stars) client.setQueryData(["starredContent", token], previous.stars);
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
      client.setQueryData<ContentItem[]>(["userContent", token], items => items?.filter(item => item._id !== contentId));
      client.setQueryData<ContentItem<string[]>[]>(["starredContent", token], items => items?.filter(item => item._id !== contentId));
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
      const key = ["starredContent", token];
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<ContentItem<string[]>[]>(key);
      const current = previous ?? [];
      const existing = current.find(item => item._id === contentId);
      const content = client.getQueryData<ContentItem[]>(["userContent", token])?.find(item => item._id === contentId);
      if (existing) client.setQueryData(key, current.filter(item => item._id !== contentId));
      else if (content) client.setQueryData(key, [...current, { ...content, tags: content.tags.map(tag => tag._id) }]);
      return { previous };
    },
    onError: (_error, { token, contentId }, context) => {
      const key = ["starredContent", token];
      if (!client.getQueryState(key)) return;
      const previous = context?.previous;
      const original = previous?.find(item => item._id === contentId);
      client.setQueryData<ContentItem<string[]>[]>(key, current => {
        const items = (current ?? []).filter(item => item._id !== contentId);
        if (original) items.splice(Math.min(previous!.indexOf(original), items.length), 0, original);
        return items;
      });
    },
    onSettled: (_data, _error, { token }) => {
      if (client.isMutating({ mutationKey: ["starToggle"] }) === 1) {
        return client.invalidateQueries({ queryKey: ["starredContent", token] });
      }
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

export const useShareBoard = (shareId: string | undefined) => {
  return useQuery({
    queryKey: ["sharedContent", shareId],
    queryFn: () => GetSharedContent(shareId),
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
