import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { TokenScope } from "../../../backend/src/shared/tokens";
import { CreateToken, GetTokens, RevokeToken } from "../services/TokenService";

const tokensKey = (token: string) => ["tokens", token];
export const useTokens = (token: string) => useQuery({
  queryKey: tokensKey(token), queryFn: ({ signal }) => GetTokens(token, signal), enabled: !!token,
});
/** `data` holds the new token, which cannot be read again. Call `reset` once the user has copied it. */
export const useCreateToken = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, ...fields }: { token: string; name: string; scopes: TokenScope[]; expiresAt: string | null }) => CreateToken(token, fields),
    // Otherwise the new token would stay in memory for minutes after Settings is closed.
    gcTime: 0,
    onSuccess: (_created, { token }) => { void client.invalidateQueries({ queryKey: tokensKey(token) }); },
  });
};
export const useRevokeToken = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ token, id }: { token: string; id: string }) => RevokeToken(token, id),
    // Also after a failure: it may have been revoked elsewhere.
    onSettled: (_result, _error, { token }) => client.invalidateQueries({ queryKey: tokensKey(token) }),
  });
};
