import { request } from "../api/client";
import type { MessageResult } from "../api/types";
import type { RevisitAction, RevisitActionResult, RevisitSettings, RevisitToday } from "../../../backend/src/shared/revisit";

export function GetRevisitToday(token: string, signal?: AbortSignal) {
  return request<RevisitToday>("/revisit/today", { token, signal });
}
export function DecideRevisit(token: string, contentId: string, action: RevisitAction | "undo") {
  return request<RevisitActionResult>(`/revisit/${contentId}/${action}`, { token, method: "POST" });
}
export function UpdateRevisitSettings(token: string, settings: Partial<RevisitSettings>) {
  return request<MessageResult>("/user/revisit", { token, method: "PUT", body: JSON.stringify(settings) });
}
export function RestoreContent(token: string, contentId: string) {
  return request<MessageResult>(`/content/${contentId}/restore`, { token, method: "POST" });
}
