import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import type { EchoesResponse } from "../../../backend/src/shared/echoes";
import { createEchoInterval, echoesKey, removeEcho } from "../api/echoes";
import { DismissEcho, GetEchoes } from "../services/EchoService";

export type EchoesState = ReturnType<typeof useEchoes>;
export function useEchoes(token: string, contentId: string, { poll = false } = {}) {
  const client = useQueryClient();
  const key = echoesKey(token, contentId);
  const [notice, setNotice] = useState("");
  const refetchInterval = useMemo(() => poll ? createEchoInterval() : false, [poll]);
  // Echoes are an extra, so failures to load them stay silent.
  const { data } = useQuery({
    queryKey: key, queryFn: ({ signal }) => GetEchoes(token, contentId, signal),
    enabled: !!token, retry: false, refetchOnWindowFocus: false, refetchInterval,
  });
  const { mutate: dismiss } = useMutation({
    mutationFn: (otherId: string) => DismissEcho(token, contentId, otherId),
    onMutate: async otherId => {
      setNotice("");
      await client.cancelQueries({ queryKey: key });
      const echoes = client.getQueryData<EchoesResponse>(key)?.echoes ?? [];
      const index = echoes.findIndex(echo => echo.item.id === otherId);
      removeEcho(client, token, contentId, otherId);
      return { echo: echoes[index], index };
    },
    onSuccess: (_result, otherId) => {
      removeEcho(client, token, contentId, otherId);
      removeEcho(client, token, otherId, contentId);
    },
    onError: (_error, otherId, context) => {
      setNotice("Unable to save that. Try again.");
      const echo = context?.echo;
      if (!echo) return;
      // Put back only this one, keeping others dismissed at the same time.
      client.setQueryData<EchoesResponse>(key, data => data && !data.echoes.some(other => other.item.id === otherId)
        ? { ...data, echoes: [...data.echoes.slice(0, context.index), echo, ...data.echoes.slice(context.index)] } : data);
    },
  });
  return { echoes: data?.echoes ?? [], notice, setNotice, dismiss };
}
