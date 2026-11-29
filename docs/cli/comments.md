# Reading Comments

`yt comment list` and `yt comment replies` read what viewers say. Both are reads: with one Channel signed in `--account` may be left out. `yt comment list --help` gives every flag and Error Code.

## Listing Comments

`yt comment list --account <channel>` lists the top-level Comments on all of the Channel's Videos, newest first. `--video <id>` lists one Video's instead. Each entry has:

- `id`: the Comment id; a top-level Comment's id is also its thread's. Pass it to `comment replies`.
- `parentId`: the Comment it replies to, `null` for a top-level Comment.
- `videoId`, `author` (`name`, and `channelId` when YouTube gives one), `text` (plain text), `publishedAt`, `updatedAt`, `likeCount`.
- `status`: `published`; `heldForReview` (possibly inappropriate) or `likelySpam`, both Held Comments; or `rejected`. Without `--held` every top-level Comment is `published`, since YouTube lists only published threads then. Elsewhere it is `null` when YouTube does not say, as it tells only the Channel that owns the Video.
- `replyCount`, and `channelReplied`: whether any reply is the Channel's. `yt` checks every reply: when a thread has more replies than YouTube sends with it, `yt` reads the rest, at 1 quota unit per 100 replies. Both are `null` on a reply.

Filters:

- `--held` lists Held Comments instead, replies included: first those held for review, then those held as likely spam. YouTube returns a thread to a held read when its top-level Comment or one of its replies has that status, so `yt` lists each reply that carries the status, and the top-level Comment when it carries the status, or when it carries none and no reply of the thread is known to have it (`status` is then `null`). When a thread has more replies than YouTube sends with it, `yt` reads the rest once, and counts one as held only when YouTube sends its status. Blind spot: a held reply that YouTube neither sends with the thread nor gives a status in the rest is not listed, and its top-level Comment may be listed in its place. So a `--held` entry with `status: null` may be a published top-level Comment standing in for a held reply `yt` never saw: do not reject or delete it without asking the user ([answering-comments.md](answering-comments.md#moderating)).
- `--unanswered` leaves out Comments the Channel wrote or has replied to, to find the ones waiting for an answer. `yt` reads on through YouTube's pages until `--limit` is filled or none remain, so a page is never empty while `next` is set, and one call can cost more than one quota unit.

The list pages with `--limit` and `--cursor`. When more remain, the last stderr line is `{"next":{"command":"...","cursor":"..."}}`: run that command for the next page, with any `--limit`. A cursor is `yt`'s own: it marks the place after the last Comment shown and works only for the Channel and the `--video`, `--held` and `--unanswered` it came from; any other cursor, YouTube's page tokens included, fails `INVALID_CURSOR` (exit 2). A cursor YouTube has since dropped fails `YOUTUBE_INVALID_VALUE` (exit 2). The place is counted within YouTube's newest-first page, so a Comment posted between two calls can push the last one shown onto the next page, where it appears again; skip an `id` already seen. Comments approved, rejected or deleted between two calls leave that page, so the next page skips as many that were never shown: after moderating, list again without `--cursor`.

A Video whose Comments are off fails `YOUTUBE_FORBIDDEN` (exit 5) with `details.reason` `commentsDisabled`; a Video id YouTube does not know fails `YOUTUBE_NOT_FOUND` (exit 3).

## Reading replies

`yt comment replies <comment> --account <channel>` lists the replies to a top-level Comment, with the same fields except `replyCount` and `channelReplied`, and `parentId` set to the Comment replied to. It pages the same way, and its cursor works only for the Comment it came from.
