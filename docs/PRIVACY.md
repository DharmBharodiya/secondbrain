# What Archive sends to Google Gemini

## Search by meaning (embeddings)

Archive turns item text and search queries into vectors with the Gemini API.

**Sent for each saved item**, automatically in the background, when it is created or its text changes. This includes private items, and existing items once migration 010 is applied:

- title, intent label, "why" and notes
- fetched page title, description and site name
- tag names

These are joined into one text of at most 2,000 characters ([`documentText.ts`](../backend/src/modules/search/documentText.ts)).

**Sent for each search:** the query text, lowercased, if it has at least three characters and the user has at least one embedding. The dashboard searches as you type, after a 300 ms pause, so partly typed queries can be sent too.

**Not sent:** user IDs, usernames, passwords, links (except that an item with no title uses its link's hostname as one), images, comments, stars, or sharing settings. Requests are made by the server with Archive's API key, so Google does not see the user's IP address. Personal details a user writes in a note are part of the text and are sent.

**Stored by Archive:** the vector, model name and a hash of the text, in the `embeddings` collection. Vectors can reveal something about the text they came from, so they are treated as private: never returned by the API, never compared across users, and deleted with the item. Query vectors are kept in memory for up to ten minutes and are not linked to a user.

Unchanged text is not sent again. There is no per-user opt-out yet. To stop sending anything to Gemini, remove `GEMINI_API_KEY` and restart: search then uses words only and AI chat is unavailable. Embedding jobs stay queued and run if a key is added later.

## AI chat

Asking a question sends the question and up to five matching items (title, notes, link, type and tags).

## What Google does with it

This depends on Google's terms and on whether the API key's project is billed. Under the [terms archived on 7 October 2025](https://ai.google.dev/gemini-api/terms-archive/terms_10_07_25), content sent through **unpaid** quota may be used to improve Google products and may be read by human reviewers, and apps offered to users in the EEA, Switzerland or the UK must use paid services. Check the [current terms](https://ai.google.dev/gemini-api/terms) before release, and use a billed project for real users' data.

## Evaluation

`npm run eval:embed` sends only the synthetic items and queries in `backend/eval/`. `npm run eval:search` sends nothing.
