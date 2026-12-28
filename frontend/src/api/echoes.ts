import type { QueryClient } from "@tanstack/react-query";
import type { EchoesResponse } from "../../../backend/src/shared/echoes";
import { ApiError } from "./client";

export const echoesKey = (token: string, contentId: string) => ["echoes", token, contentId];

// A new item is embedded in the background, so ask again until it is ready or the time is up.
export function createEchoInterval() {
  let startedAt: number | undefined;
  return (query: { state: { data: EchoesResponse | undefined; error: unknown } }): 3000 | false => {
    startedAt ??= Date.now();
    const { data, error } = query.state;
    // The API refusing the request, for example at its rate limit, is an answer too.
    if ((data && data.status !== "pending") || (error instanceof ApiError && error.status >= 400 && error.status < 500)) return false;
    return Date.now() - startedAt < 30000 ? 3000 : false;
  };
}

export function removeEcho(client: QueryClient, token: string, contentId: string, otherId: string) {
  client.setQueryData<EchoesResponse>(echoesKey(token, contentId), data => data && { ...data, echoes: data.echoes.filter(echo => echo.item.id !== otherId) });
}
/** A deleted item has no echoes and is nobody's echo. */
export function forgetEchoesOf(client: QueryClient, token: string, contentId: string) {
  for (const [key, data] of client.getQueriesData<EchoesResponse>({ queryKey: ["echoes", token] })) {
    if (data) client.setQueryData<EchoesResponse>(key, { ...data, echoes: key[2] === contentId ? [] : data.echoes.filter(echo => echo.item.id !== contentId) });
  }
}
