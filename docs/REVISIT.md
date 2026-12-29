# Revisit

Revisit is a short daily list of things you saved, each with a plain reason for being there. It exists because saving something is not the same as seeing it again.

The list comes from fixed rules over your own data. No AI model writes or picks anything, so the same library on the same day always gives the same list. The rules are in [`selection.ts`](../backend/src/modules/revisit/selection.ts).

## Which items can appear

An item can be on today's list if all of these hold:

- it is not archived
- you have not marked it as done
- you have not put it off to a later time that has yet to come
- it has not been on a list in the last 3 days (72 hours)
- at least one reason below applies to it.

## Reasons

An item that fits several reasons gets the first one in this table, except for the [anniversary place](#order-and-size).

| Reason | When it applies | What you read | Weight |
| --- | --- | --- | --- |
| To try | Saved "to try" at least 7 days ago and never opened | You saved this to try 9 days ago and haven't opened it | 1.0 |
| To learn | Saved "to learn" at least 7 days ago and never opened | You saved this to learn 9 days ago and haven't opened it | 0.9 |
| Starred | Starred, saved at least 7 days ago and never opened | You starred this but haven't opened it since you saved it 12 days ago | 0.8 |
| Related | Similar to something you saved or opened in the last 3 days | Related to "Overnight sourdough loaf", which you saved yesterday | 0.7 |
| One year ago | Saved exactly one year ago today | You saved this one year ago today | 0.6 |
| Six months ago | Saved exactly six months ago today | You saved this six months ago today | 0.55 |
| Not opened lately | Saved as a reference or for inspiration, and not opened for at least 60 days (or never, and saved that long ago) | You saved this as a reference and last opened it 3 months ago | 0.5 |

Details:

- Days are calendar days in your time zone, so "yesterday" means what you expect. Without a known time zone, UTC is used.
- "Related" uses the same stored vectors and the same threshold as [Echoes](ECHOES_EVAL.md), and respects pairs you marked as not related. It looks at your 20 most recently saved or opened items, and up to three similar items for each. An item you saved or opened in the last 3 days is not brought back this way, because you have just seen it. With AI features off there are no vectors, so this reason never applies.
- If a month is too short for an anniversary, its last day counts: something saved on 31 August comes up on 28 (or 29) February.

## Order and size

**Score = weight × age factor.** The age factor grows evenly from 1.00 for something saved today to 1.10 for something saved a year ago or earlier. That is less than the gap between any two weights, so the reason always decides first and age only orders items with the same reason, oldest first. Remaining ties are settled by item ID.

**One place is kept for an anniversary.** An anniversary lasts a single day, and stronger reasons would often crowd it out. So if any item was saved exactly one year or six months ago, the best one is on the list, and the anniversary is the reason shown even if the item also fits a stronger one. One year comes before six months. Other anniversary items compete for the remaining places by score as usual, and without any anniversary the place is not held back.

The list then takes items from the highest score down until it has as many as you chose in Settings (3, 5 or 7; 5 by default), and skips an item if the list already has two of the same type (such as article or note) or two from the same site. The anniversary item counts too. This variety is a preference, not a promise: any places it leaves open go to the next highest scores, whatever their type or site. So a list is shorter than the number you chose only when no other item has a reason to come back that day, and a library of nothing but articles gets a full list too.

## One list per day

Your list is made the first time you ask for it on a given day, and then stays the same until midnight in your time zone. Changing the number of items or saving new things affects the next list. Lists are stored in `revisit_days` and deleted after seven days.

## What you can do with an item

| Action | Effect |
| --- | --- |
| **Open** | Shows the item and records that you opened it, like anywhere else in Archive. It stays on today's list until you decide what to do with it. |
| **Done** | It served its purpose. It never comes back in Revisit, and otherwise stays where it is. |
| **Later** | Puts it off for 3 days the first time, then 7, then 14, then 30 days each time after that. When the wait is over it can be chosen again; it does not jump the queue. |
| **Let go** | Moves it to Archived. |
| **Undo** | Takes back what you last chose for an item on today's list, including the longer wait after "Later". |

Choosing a second action for the same item replaces the first. Yesterday's list still accepts actions, so a page left open past midnight keeps working.

**Archived** items are hidden from the Library, Starred, the Inbox and Echoes. They still turn up in search, Ask and the command palette, marked "Archived". To see them all, use the Archived filter in the Library; to bring one back, open it and choose Restore. Archiving deletes nothing.

**Public items stay public** when you let them go. If others can still see the item, the message says where and offers **Make private too**: "This is still on your public board" while your board is shared, "This is still visible in 2 public trails" if it is in published [trails](TRAILS.md), or "This is still on your public board and in 2 public trails" for both. Trails count whether or not the board is shared. If the item can be seen in neither place, the message says nothing about it. Making the item private takes it off the board and out of what visitors see in trails. Undo puts the item back on the list but does not make it public again.

## A simulated month

[`revisitSimulation.test.ts`](../backend/test/revisitSimulation.test.ts) runs the real service for 30 days (2 to 31 December 2026) over the 200 synthetic items used to evaluate search, with every seventh item starred. It does so twice: with the whole library and five items a day, and with only its articles and seven items a day. A script takes the shown cards in turn: done, later, open, let go, later, ignore, done.

It checks every day that no item came back before its wait or the 3-day rest ended, that done and archived items never returned, that no list was longer than it should be, that a list was short only when no other item had a reason (not checked for "related"), that an anniversary was listed on exactly the days when an item with one was available (not resting, done or archived), and that the list was unchanged in the evening. All of these held. In the mixed library no list needed more than two items of a type or site, and every reason appeared at least once:

| Measure | Whole library, 5 a day | Articles only, 7 a day |
| --- | --- | --- |
| Items in the library | 200 | 113 |
| Items shown | 150 (97 different) | 181 (107 different) |
| Full days | 30 of 30 | 24 of 30 |
| Items per day | 5 to 5 | 0 to 7 |
| Days with an anniversary | 3 | 2 |
| Reason `try_unopened` | 65 | 41 |
| Reason `learn_unopened` | 39 | 80 |
| Reason `starred_unopened` | 15 | 7 |
| Reason `related_recent` | 8 | 5 |
| Reason `saved_one_year_ago` | 3 | 2 |
| Reason `saved_six_months_ago` | 1 | 0 |
| Reason `not_opened_lately` | 19 | 46 |
| Script: done | 43 | 51 |
| Script: later | 43 | 52 |
| Script: letgo | 21 | 26 |
| Script: open | 22 | 26 |
| Script: ignore | 21 | 26 |

The library has many unopened items to try and to learn, so those reasons fill most places. The articles-only library has 113 items, of which 77 are gone for good by the end of the month and others are put off, so at seven a day it runs out of items with a reason on some days. Before a place was kept for anniversaries, `saved_one_year_ago` appeared once instead of three times in the whole library. The test fails if these numbers change without this table changing too.

## API

`GET /api/v1/revisit/today` returns `{ enabled, date, entries, remaining, nextListAt }`. The contract is in [`shared/revisit.ts`](../backend/src/shared/revisit.ts). `entries` holds the whole list, including items already dealt with, and `remaining` counts the ones still waiting for a decision. With Revisit turned off it returns `enabled: false` and stores nothing.

`PUT /api/v1/user/revisit` changes any of `revisitEnabled`, `revisitPerDay` (3, 5 or 7) and `timeZone` (an IANA name such as `Asia/Kolkata`).

`POST /api/v1/revisit/:contentId/{done|later|letgo|undo}` acts on an item of today's or yesterday's list, and returns 404 for anything else. Repeating a request changes nothing. The reply to `letgo` has `onPublicBoard: true` if the item is public and board sharing is on, and `publicTrailCount` if it is public and in at least one public trail. `PUT /api/v1/content/:id/visibility` with `{ "sharing": "private" }` makes it private.

`POST /api/v1/content/:id/restore` takes an item out of the archive, and `GET /api/v1/content?view=archived` lists archived items.

All Revisit routes share a limit of 120 requests per minute per user.
