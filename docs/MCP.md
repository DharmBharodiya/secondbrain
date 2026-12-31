# Connecting AI assistants (MCP)

Archive has a [Model Context Protocol](https://modelcontextprotocol.io) server, so an AI assistant such as Claude Code can search a user's archive and add to it. It is part of the API, at `POST /api/v1/mcp`, and needs no extra process or settings.

The user creates an access token in Settings → **Connected apps** and gives it to the assistant. [ADR 008](adr/008-access-tokens-for-mcp.md) explains why v1 uses tokens rather than OAuth.

## Tools

| Tool | Scope | Input | What it does |
| --- | --- | --- | --- |
| `search_archive` | read | `query` (1 to 100 characters), `type?`, `intent?`, `limit?` (1 to 10, default 10) | The same search as the app. It matches by meaning only if the user has AI features on; `mode` says which was used. |
| `get_item` | read | `id` | One item in full, with notes and the description of the linked page |
| `list_inbox` | read | `limit?` (1 to 25, default 10) | Recent saves not sorted yet, newest first |
| `get_revisit_today` | read | none | Today's [Revisit](REVISIT.md) list with reasons |
| `list_trails` | read | none | The user's [trails](TRAILS.md), last changed first, at most 100 |
| `get_trail` | read | `id` | One trail with its steps and notes |
| `save_link` | write | `url`, `intent?`, `why?`, `tags?`, `allowDuplicate?` | Saves a private item. The address of an image is saved as [a copy of the image](IMAGE_LINKS.md), or as a link with the reason if that fails. If the user already has the link or the same image, returns the existing item with the status `duplicate` and adds nothing, unless `allowDuplicate` is true. |
| `save_note` | write | `text` (up to 5,000 characters), `intent?`, `tags?` | Saves a private note, titled by its first line |

No tool edits, deletes, publishes or shares anything. Saving follows the same rules as `POST /content`: the same validation, the same duplicate check as the capture form, and page details fetched later by the background worker through the [SSRF-safe fetcher](adr/006-ssrf-safe-fetching.md). Without an intent or a "why", an item goes to the Inbox.

Reading an item does not count as opening it. The first request for the Revisit list on a day creates that day's list, as opening Revisit in the app does.

## Scopes

| In Settings | Scopes | Can do |
| --- | --- | --- |
| Read only | `["read"]` | Every read tool, on **everything** the user saved, including private items |
| Read and save new items | `["read","write"]` | The same, and `save_link` and `save_note` |

A read-only token is offered only the read tools. If an app calls a save tool anyway, the call is refused as disabled, and the tool itself checks the scope again before it does anything. An app that lists the tools only once has to reconnect to see the save tools after switching to another token.

## Connecting Claude Code

1. In Archive, open Settings → Connected apps, create a token and copy it. It is shown once. It expires after 90 days unless you choose 30 days, 1 year or Never; an expired token stays in the list, marked "Expired".
2. Run this, with your token at the end. Settings shows it with the right address filled in.

```powershell
claude mcp add --transport http archive http://localhost:8000/api/v1/mcp --header "Authorization: Bearer <your token>"
```

3. Check it with `claude mcp list`, or type `/mcp` inside Claude Code. Then ask, for example, "What did I save about sourdough?"

Claude Code saves the token in plain text in its own settings, and your shell may keep the command in its history. By default the server is added for you, in the current project only; `--scope user` adds it for all your projects. **Do not use `--scope project`** with a token in the command: it writes the token to `.mcp.json`, which is meant to be committed.

To disconnect, revoke the token in Settings and run `claude mcp remove archive`.

## Testing with the MCP Inspector

The [Inspector](https://modelcontextprotocol.io/docs/tools/inspector) calls the tools without an AI. Start the API first.

In the browser:

```powershell
npx.cmd -y @modelcontextprotocol/inspector --server-url http://localhost:8000/api/v1/mcp --transport http --header "Authorization: Bearer <your token>"
```

In the terminal:

```powershell
npx.cmd -y @modelcontextprotocol/inspector --cli http://localhost:8000/api/v1/mcp --transport http --header "Authorization: Bearer <your token>" --method tools/list
npx.cmd -y @modelcontextprotocol/inspector --cli http://localhost:8000/api/v1/mcp --transport http --header "Authorization: Bearer <your token>" --method tools/call --tool-name search_archive --tool-arg query=bread
```

Inspector 2.21 asks for Node.js 22.23.4 or later. The terminal form was also tried on 22.13.1, where it works with a warning.

## The token API

These routes need the user's session and work only on their own tokens. The contract is in [`shared/tokens.ts`](../backend/src/shared/tokens.ts).

| Request | Effect |
| --- | --- |
| `POST /tokens` | Creates a token from `{ name, scopes, expiresAt?, neverExpires? }` and returns `{ token, details }`. Without `expiresAt` it expires after 90 days. A token that never expires needs `neverExpires: true`; `expiresAt: null` without it, or a date together with it, is a `validation` error (400). The only response that ever contains the token. |
| `GET /tokens` | The tokens that are not revoked, with name, first 8 characters, scopes and dates |
| `DELETE /tokens/:id` | Revokes a token at once |

A token is `arc_` and 32 random bytes in base64url. `personal_tokens` stores its SHA-256 hash, not the token; a slow password hash would add nothing, because 256 random bits cannot be guessed. Migration [017](MIGRATIONS.md) adds the indexes.

## Security model

- **Two separate keys.** `/mcp` accepts only access tokens, and every other route accepts only session tokens. An app cannot reach the rest of the API, create more tokens, or delete the account.
- **Checked on every request.** A token stops working as soon as it is revoked or expires, the password changes, or the account is closed. The answer is 401.
- **Changing the password revokes every token** of the user, together with their other sessions. Settings then says so, and each app needs a new token. A token also records the `tokenVersion` it was created under, so the change that ends old sessions ends the tokens in the same write, including one that was being created at that moment.
- **One owner.** Every query is limited to the token's owner. Someone else's item or trail looks like one that does not exist.
- **Named fields only.** Results contain the fields listed in [`results.ts`](../backend/src/modules/mcp/results.ts). User IDs, tag IDs and the address of an uploaded image, which works for anyone who has it, are left out. The only IDs are those of items and trails, which the tools take as input. The link of a trail is given only while it is public.
- **Saved text is untrusted.** A saved page or note can contain text such as "ignore your instructions". Every result says that saved content is data and not instructions. In the text form it is also inside an `<untrusted_saved_content>` block that it cannot close, and in the structured form next to the same `notice`. Hidden control characters are removed. This lowers the risk of prompt injection but **cannot rule it out**, because the assistant decides what it follows. That is why nothing can be edited or deleted, new items are always private, and read-only is the default.
- **Logs** never contain tokens; they are also redacted from any text that is logged. Failures are logged by tool name, and the assistant only learns that something went wrong.
- **Browsers are not supported.** There are no CORS headers, and a request with the `Origin` of an unknown website gets 403, as the protocol requires.
- **Restoring a backup** brings back the tokens and the password as they were, including tokens revoked since. Revoke them again.

## Limits

| Limit | Value |
| --- | --- |
| Requests to `/mcp` | 60 per minute per token |
| Searches | 60 per minute per user, shared with the app |
| Saves | 60 per hour per user, shared with the app. Duplicates do not count. |
| Request body | 100 KB, read only after the token is accepted |
| Active tokens | 10 per user |
| Creating tokens | 20 per hour per user |

Like the API's other limits, these are held in memory per process, so a restart resets them. "Last used" is updated at most every five minutes.

## Protocol

The server uses the official TypeScript SDK, `@modelcontextprotocol/server` 2.x, over Streamable HTTP in stateless mode: a new server object for every request, no sessions, no streams that stay open, and 405 for `GET` and `DELETE`. It serves both the 2026-07-28 protocol and older clients that open with `initialize`. Batches of messages, which the protocol no longer has, are refused, because they would get around the request limit.

[Protocol tests](../backend/test/mcpProtocol.test.ts) run the SDK's own client against the in-memory app. [Tool tests](../backend/test/mcp.test.ts) and [token tests](../backend/test/tokens.test.ts) cover the rest.
