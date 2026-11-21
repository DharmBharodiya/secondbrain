import type { QueryClient } from "@tanstack/react-query";
import type { BoardState, PublicBoard, UserResult, UserSummary } from "./types";

export function updateProfile(client: QueryClient, token: string,
  patch: Partial<Pick<UserSummary, "username" | "sharedQuote">>) {
  client.setQueryData<UserResult>(["user", token], current => current?.user
    ? { ...current, user: { ...current.user, ...patch } } : current);
  const board = client.getQueryData<BoardState>(["boardSharing", token]);
  if (board?.path?.startsWith("/brain/")) {
    const shareId = board.path.slice("/brain/".length);
    client.setQueryData<PublicBoard>(["sharedContent", shareId], current => current
      ? { ...current, shareQuote: { ...current.shareQuote, ...patch } } : current);
  }
  return Promise.all([
    client.invalidateQueries({ queryKey: ["user"] }),
    client.invalidateQueries({ queryKey: ["sharedContent"] }),
  ]);
}
