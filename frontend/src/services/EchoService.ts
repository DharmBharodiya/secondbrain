import { request } from "../api/client";
import type { MessageResult } from "../api/types";
import type { EchoesResponse } from "../../../backend/src/shared/echoes";

export function GetEchoes(token: string, contentId: string, signal?: AbortSignal) {
  return request<EchoesResponse>(`/content/${contentId}/echoes`, { token, signal });
}
export function DismissEcho(token: string, contentId: string, otherId: string) {
  return request<MessageResult>(`/content/${contentId}/echoes/${otherId}/dismiss`, { token, method: "POST" });
}
