// The personal access token API contract. Shared with the frontend, so keep this file free of runtime dependencies.
export const TOKEN_NAME_MAX = 60;
export const TOKENS_MAX = 10;
export const TOKEN_DEFAULT_DAYS = 90;
export type TokenScope = "read" | "write";
/** Without `expiresAt` a token expires after TOKEN_DEFAULT_DAYS. One that never expires needs `neverExpires: true`. */
export interface NewToken { name: string; scopes: TokenScope[]; expiresAt?: string | null; neverExpires?: boolean }
/** Everything the API ever says about a token after it was created. `prefix` is its first 8 characters. */
export interface TokenSummary {
  id: string; name: string; prefix: string; scopes: TokenScope[];
  createdAt: string; lastUsedAt: string | null; expiresAt: string | null;
}
/** The only response that contains the token itself. */
export interface CreatedToken { token: string; details: TokenSummary }
