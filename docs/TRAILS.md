# Trails

A trail is an ordered list of your own items with your notes between them, such as "How I learned to make sourdough". Trails are private until you publish them.

## What is stored

One document per trail in `trails`:

| Field | Contents |
| --- | --- |
| `title` | 1 to 100 characters |
| `description` | Markdown, at most 2,000 characters |
| `slug` | 128 random bits as 22 URL-safe characters. It is the public link, `/t/<slug>`, and never changes. |
| `visibility` | `private` (the default) or `public` |
| `steps` | At most 50, in order: `contentId` and a Markdown `note` of at most 1,000 characters |
| `createdAt`, `updatedAt`, `publishedAt` | `publishedAt` is when the trail last became public, and `null` while it is private |

Deleting an item removes its steps from the owner's trails. Deleting the account deletes the trails. The data export lists them under `trails`.

## API

Everything except the public trail needs a session and works only on the caller's own trails; anyone else's answers 404, like one that does not exist. The limit is 120 requests per minute per user, shared by these routes.

| Request | Effect |
| --- | --- |
| `GET /trails` | The caller's trails, last changed first, with step counts |
| `POST /trails` | Creates a private trail from `title` and, optionally, `description` and `steps` |
| `GET /trails/:id` | One trail with its steps |
| `PATCH /trails/:id` | Changes `title`, `description` or both |
| `DELETE /trails/:id` | Deletes the trail, not its items |
| `PUT /trails/:id/steps` | Replaces the whole ordered list, `{ steps: [{ contentId, note }] }`. An item can appear once. If any is not the caller's, nothing changes and the `unknown_items` error lists the IDs in `fields`. |
| `PUT /trails/:id/visibility` | Publishes or unpublishes, `{ visibility, makePublic? }` |
| `GET /public/trails/:slug` | The public view, without a session. Limited to 120 requests per minute per IP address. |

**Publishing** needs every item to be public. Otherwise it fails with 409 `private_items`, which lists the private items in `fields`. `makePublic` holds the IDs of the private items the owner agreed to make public. They are changed in the same way as by `PUT /content/:id/visibility`, and only if they cover every private item in the trail; if not, nothing changes. IDs that are not in the trail are ignored.

## What visitors see

The title, description, owner's username, and the public items in order with their notes. Each item has the same fields as on the public board, which include the item's own notes. Visitors never see the intent, "why", open history or archived state.

- An item that is private is left out along with its note, whether it became private later or was added after publishing. It comes back if it is made public again.
- An unpublished trail answers 403 `trail_private`. An unknown link, or one of a deleted account, answers 404.
- The link works whether or not the owner's board is shared. While the board is shared, it also lists the owner's public trails, counting only the steps visitors can see.
- Making an item public also puts it on the owner's board, if that is shared.
