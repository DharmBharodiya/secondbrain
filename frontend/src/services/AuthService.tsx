import { request } from "../api/client";
import type { MessageResult, UserResult } from "../api/types";

export type LoginInput = { username: string; password: string };
export type SignupInput = LoginInput & { sharedQuote: string; aiFeaturesEnabled: boolean };

export function SignupService({ username, password, sharedQuote, aiFeaturesEnabled }: SignupInput) {
  return request<MessageResult>("/signup", { method: "POST", body: JSON.stringify({ username, password, sharedQuote, aiFeaturesEnabled }) });
}
export function LoginService({ username, password }: LoginInput) {
  return request<MessageResult & { token: string }>("/signin", { method: "POST", body: JSON.stringify({ username, password }) });
}
export function UserFetchService(token: string) { return request<UserResult>("/user", { token }); }
export function DeleteAccountService({ token, password, confirmation }: { token: string; password: string; confirmation: string }) {
  return request<MessageResult>("/user", { token, method: "DELETE", body: JSON.stringify({ password, confirmation }) });
}
