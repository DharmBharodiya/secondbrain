# 008: Personal access tokens for MCP, not OAuth

## Context

AI assistants reach Archive through an MCP endpoint and need a way to act for one user. The MCP specification describes OAuth 2.1 for this, but makes authorization optional. Archive has its own username and password sign-in, one API instance, and no OAuth server.

## Decision

For v1, users create **personal access tokens** in Settings and paste them into their assistant's configuration.

- 256 random bits with the prefix `arc_`, shown once and stored as a SHA-256 hash.
- Scopes `read`, or `read` and `write`. Optional expiry. Revoked one by one.
- Accepted only on `/mcp`. Session tokens are not accepted there, and access tokens are accepted nowhere else.

## Alternatives

| Option | For | Against |
| --- | --- | --- |
| **Personal access tokens (chosen)** | Small, easy to test and revoke; works with every client that can send a header, such as Claude Code | The user handles a secret; no consent screen; clients that only support OAuth cannot connect |
| OAuth 2.1 with our own authorization server | The specification's way; nothing to copy; short-lived tokens | Needs consent pages, client registration, PKCE, refresh tokens and metadata: a lot of security-critical code for few users |
| OAuth through an external provider | Less code of our own | A new service and data processor, and accounts would have to be linked to it |
| The app's session token | Nothing to build | Full access to the account, expires after 7 days, and can only be revoked by ending every session |

## Consequences

- A stolen token works until it is revoked or expires, so it can never edit, delete or publish, and the app shows when it was last used. Settings suggests expiry after 90 days, and a token that never expires has to be chosen.
- The 401 response has no OAuth metadata, so a client that tries to sign in by itself fails and needs the header.
- Clients that need OAuth, such as connectors on claude.ai, are the reason to reconsider. OAuth can be added next to the tokens: only the check in [`mcp.routes.ts`](../../backend/src/modules/mcp/mcp.routes.ts) decides who the caller is, and the tools need just a user and scopes.

Usage, limits and the security model are in [MCP.md](../MCP.md).
