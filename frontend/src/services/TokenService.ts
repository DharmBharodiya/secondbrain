import { request } from "../api/client";
import type { MessageResult } from "../api/types";
import type { CreatedToken, TokenScope, TokenSummary } from "../../../backend/src/shared/tokens";

export async function GetTokens(token: string, signal?: AbortSignal) {
  return (await request<{ tokens: TokenSummary[] }>("/tokens", { token, signal })).tokens;
}
export function CreateToken(token: string, fields: { name: string; scopes: TokenScope[]; expiresAt: string | null }) {
  return request<CreatedToken>("/tokens", { token, method: "POST", body: JSON.stringify(fields) });
}
export function RevokeToken(token: string, id: string) {
  return request<MessageResult>(`/tokens/${id}`, { token, method: "DELETE" });
}
