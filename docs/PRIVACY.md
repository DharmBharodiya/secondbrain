# Where Archive sends user data

The public version of this page is [`PrivacyPage.tsx`](../frontend/src/pages/PrivacyPage.tsx), at `/privacy`. Change both together.

| Provider | Receives |
| --- | --- |
| Google Gemini | Item text, search queries and Ask questions of users who have AI features on. Details below. |
| Cloudinary | Uploaded images, and copies of images saved by their address or pasted. Anyone with an image's direct URL can open it, even if the item is private. |
| MongoDB Atlas | The database: usernames, password hashes, taglines, settings, items, stars, comments, boards, vectors, Ask conversations, pairs of items marked as not related, trails, hashes and details of access tokens, and jobs. |
| Render | Runs the API, so all API traffic passes through it, including IP addresses, and it holds the server's logs. |
| Vercel | Serves the frontend, so it sees IP addresses and page requests. API traffic goes from the browser to Render, not through Vercel. |
| Apps the user connects | Whatever the app asks for with the access token the user gave it. Details below. |

The server also fetches saved links for their metadata, and the preview image each page names, to work out its [colors](COLOR_SEARCH.md). It reads uploaded images from Cloudinary for the same purpose. The colors are worked out on the server, sent to nobody, and stored on the item; the image is not kept. When a user pastes the [address of an image](IMAGE_LINKS.md), the server downloads the image and stores a copy on Cloudinary, together with its original address, size and a hash of the file. The site sees a request from the server. Before saving, the browser also loads a preview from that site, which then sees the user's IP address but not that it came from Archive. Migration 019 does the same, without the preview, for links to images saved earlier. The copy is deleted with the item or the account.

The browser loads previews directly from sites such as YouTube, X, Instagram, Pinterest and Spotify.

## Connected apps

A user can create an access token in Settings and give it to an AI assistant, which then uses Archive through [MCP](MCP.md). Nothing is sent to an app until the user does this, and there are no tokens by default.

**An app with a token can receive** everything the user saved, private items included: titles, links, types, notes, tags, intents, "why", page descriptions, dates, whether an item is starred, archived, public or has an image, the Revisit list, and trails with their notes. Archive answers what the app asks for; it does not send anything by itself. The app passes what it reads to its own AI provider, whose terms then apply, whatever the user's AI features setting says.

**It never receives** the username, password, user ID, comments, Ask conversations, other users' data, tokens, or the address of an uploaded image or of Archive's copy. For an image saved by its address, it receives the original address.

**With "Read and save"** it can also add private items. No app can edit, delete, publish or share.

**The AI features setting still decides what Archive sends to Gemini.** While it is on, an app's search query is sent for embedding like any other search, and items it saves are embedded like any other item. While it is off, neither is sent.

**Stored by Archive** in `personal_tokens`: the token's name, a SHA-256 hash of it, its first 8 characters, scopes, and when it was created, last used (to within five minutes), expires and was revoked. The token itself is not stored, and neither is what an app asked for. Changing the password revokes every token. Revoking a token stops access at once but cannot take back what the app already received. The record of a revoked token is kept until the account is deleted. The data export lists the names and dates of tokens, nothing else about them.

## The AI features setting

Each user has `aiFeaturesEnabled`, on by default for new and existing accounts. It is a checkbox at signup and a toggle in Settings (`PUT /user/ai-features`). While it is off:

- nothing of theirs is sent to Gemini. The setting is checked when a job is queued and again just before sending, so jobs queued earlier send nothing. A request already under way when they opt out is not recalled, but its vector is removed;
- a background job (`purge-embeddings`) deletes their stored vectors, which search stops using at once;
- search matches words only, Ask returns `ai_unavailable`, and no related items (Echoes) are shown. Past Ask conversations are kept, and can still be read and deleted.

The data export includes the setting. Deleting the account also stops all AI use at once; see [Deleting an account](#deleting-an-account).

Turning it back on queues their items again, three seconds apart. Opting out cannot take back what Google has already received.

## Deleting an account

Settings → **Delete account** (`DELETE /user`) asks for the current password and the phrase `delete my account`, and is limited to five attempts per 15 minutes per user. It cannot be undone.

**At once:** every session ends, connected apps lose access, sign-in stops working, the public board, its comments and public trails return 404, and nothing more is sent to Gemini.

**In the background**, a `delete-account` job starts after one minute, so requests already under way can finish. It normally completes within a few minutes; large libraries and other queued jobs can make it longer. It deletes:

- their items, with everyone's stars on them, and the items' vectors and jobs
- their uploaded and copied images on Cloudinary
- tags that no remaining item uses. A sweep every ten minutes also removes unused tags, checking up to 200 each time
- their own stars, their comments on any board, everyone's comments on their board, their board link, their Ask conversations, the pairs they marked as not related, their Revisit lists, their trails, their access tokens, and jobs that name them
- their entries in the backup collections of migrations 001 and 004
- last, the user record. Until then the username stays taken.

A failed job is retried up to five times, and a sweep every ten minutes queues it again for as long as the user record exists. The job needs a running worker (`WORKER_ENABLED`).

**What stays:**

- an image Cloudinary failed to delete. The failure does not stop the deletion: the image's ID, with nothing about the user, goes into `pending_asset_deletions` and is retried for about seven days. After that it is marked failed, and an operator has to remove the image ([OPERATIONS.md](OPERATIONS.md))
- images from before image IDs were stored, if migration 004 has not recorded an ID for them
- tag names that other users' items also use. Tags are shared and have no owner
- the finished job, holding only the user ID, for seven days
- the user ID and deletion date in `account_deletions`, for 60 days, so that the account can be deleted again if an older backup is restored ([MIGRATIONS.md](MIGRATIONS.md#restoring-a-backup))
- a copy in any manual database backup made before the deletion, until that backup expires
- server logs, and anything Google has already received

## Backups

Archive has no automatic database backups. The operator makes manual backups before migrations and keeps them for up to 30 days, after which they are deleted. A deleted account may remain in those backups until they expire. If one is restored, accounts deleted since it was made are deleted again.

## Search by meaning (embeddings)

Archive turns item text and search queries into vectors with the Gemini API.

**Sent for each saved item**, automatically in the background, when it is created or its text changes. This includes private items, and existing items once migration 011 is applied, for users with AI features on:

- title, intent label, "why" and notes
- fetched page title, description and site name
- tag names

These are joined into one text of at most 2,000 characters ([`documentText.ts`](../backend/src/modules/search/documentText.ts)).

**Sent for each search:** the query text, lowercased, if it has at least three characters and the user has AI features on and at least one embedding. The dashboard searches as you type, after a 300 ms pause, so partly typed queries can be sent too.

**Not sent:** user IDs, usernames, passwords, links (except that an item with no title uses its link's hostname as one), images, comments, stars, or sharing settings. Requests are made by the server with Archive's API key, so Google does not see the user's IP address. Personal details a user writes in a note are part of the text and are sent.

**Stored by Archive:** the vector, model name and a hash of the text, in the `embeddings` collection. Vectors can reveal something about the text they came from, so they are treated as private: never returned by the API, never compared across users, and deleted with the item. Query vectors are kept in memory for up to ten minutes and are not linked to a user.

**Echoes** (related items) compares the vectors already stored for one user with each other and sends nothing to Gemini. When a user marks two items as not related, the two item IDs and the date are kept in `echo_dismissals` until either item or the account is deleted. The data export includes them.

**Revisit** (the daily list) is worked out on the server from fixed rules and stored vectors, and sends nothing to Gemini. Archive keeps the lists of the last seven days in `revisit_days` (item IDs, the reason shown, which can name another item, and what the user chose), and on each item when it was last shown, snoozed until, marked as done or archived. It also stores the time zone the browser reports, to know when the user's day starts. Deleting an item removes it from the lists; deleting the account removes the lists. The data export includes these dates and settings, but not the lists.

**Trails** are stored in `trails`: title, description, the chosen items and the notes about them. They are private until published, and nothing in them is sent to Gemini. A published trail can be read by anyone with its link, whether or not the board is shared; see [TRAILS.md](TRAILS.md) for exactly what it shows. Deleting an item removes it from its owner's trails; deleting the account removes the trails, and their links stop working at once. The data export includes them.

Unchanged text is not sent again. To stop sending anything to Gemini for all users, remove `GEMINI_API_KEY` and restart: search then uses words only, and Ask is unavailable. Embedding jobs stay queued and run if a key is added later.

## Ask (`POST /ask`)

**Sent for each question:** the question, and up to ten matching items: title, type, intent label, "why", notes, tag names, and fetched page title, description and site name, at most 800 characters per item ([`answer.v1.ts`](../backend/src/modules/ask/prompts/answer.v1.ts)). The question is also sent for embedding, like a search. In a continued conversation, the last three questions and answers and the titles of the items they cited are sent too.

**Not sent:** user IDs, database IDs or links (except a link's hostname as the title of an untitled item).

**Stored by Archive:** questions, answers, short quotes and the IDs of cited items, in the `conversations` collection. They are deleted 30 days after the conversation's last message, or when the user deletes the conversation or their account. An answer still being written when the account is deleted can be saved afterwards; a sweep every ten minutes removes it. Deleting an item does not remove what an earlier answer said about it. The data export includes conversations.

## What Google does with it

Archive uses the **free tier** (unpaid quota). Under the [Gemini API terms](https://ai.google.dev/gemini-api/terms) effective 23 March 2026, checked on 27 December 2026, Google uses content sent through unpaid quota, and the responses, to improve its products, and human reviewers may read it. The same terms say that apps offered to users in the EEA, Switzerland or the UK may use **only paid services**; the opt-out does not change that.

## Evaluation

`npm run eval:embed` sends only the synthetic items and queries in `backend/eval/`. `npm run eval:search`, `npm run eval:echoes` and `npm run eval:colors` send nothing. `npm run eval:ask` sends the synthetic items and questions in `backend/eval/ask/`, and the synthetic items that match them.
