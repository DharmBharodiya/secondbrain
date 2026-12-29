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
