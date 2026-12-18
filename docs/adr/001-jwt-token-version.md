# 001: JWT with tokenVersion

Status: records the current implementation. Recorded 2026-12-18.

## Context and decision

The browser already sends an Authorization header. Keep expiring HS256 JWTs with `sub` and `tv` claims, defaulting to seven days. Authentication loads the user's `tokenVersion` and rejects missing users or mismatched versions. Password changes increment that version and return a fresh token. Bearer and legacy raw tokens are accepted.

## Alternatives and consequences

| Option | Trade-off |
| --- | --- |
| JWT + tokenVersion (current) | Password changes revoke older tokens without a refresh-token lifecycle; every authenticated request needs a user lookup. |
| Short-lived access + refresh tokens | Deferred by the roadmap because it adds refresh and rotation complexity; no refresh endpoint exists today. |
| HttpOnly cookies | A transport alternative, not a replacement for expiry/revocation. The roadmap notes better isolation from JavaScript, but requires CSRF, SameSite and credentialed CORS decisions. |

The current token remains in localStorage and is accessible to page scripts. Logout clears browser auth state; the centralized 401 handler also clears the query cache. Neither revokes the server-side token. Password changes revoke old tokens; no separate "log out everywhere" endpoint is implemented.

Evidence: [roadmap section 8.3](../ARCHIVE_PRODUCT_TRANSFORMATION_ROADMAP.md), [token signing](../../backend/src/utils/tokens.ts), [middleware](../../backend/src/middlewares/AuthMiddleware.ts), [401 integration](../../frontend/src/App.tsx), [auth provider](../../frontend/src/Context/AuthProvider.tsx), [revocation tests](../../backend/test/auth.test.ts).
