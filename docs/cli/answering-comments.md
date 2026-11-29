# Answering and moderating Comments

`yt comment reply`, `yt comment moderate` and `yt comment delete` act on one Comment as the Channel, so each needs `--account`. Take the Comment's id from `yt comment list` or `yt comment replies` ([comments.md](comments.md)). Each first reads the Comment (1 quota unit) and fails `YOUTUBE_NOT_FOUND` (exit 3) when YouTube has none with that id; the write itself costs 50 units. `--dry-run` prints the Comment as `yt` reads it and what would change, and writes nothing, so a batch of answers can be reviewed first. `yt comment <command> --help` gives every flag and Error Code.

The Comment these commands print has the fields `comment list` gives, without `replyCount` and `channelReplied`. YouTube's answer to a single Comment read by its id carries no `videoId` and never a status ([Google's `comments` resource](https://developers.google.com/youtube/v3/docs/comments#snippet.moderationStatus): `moderationStatus` is not set for a request with the `id` filter), so the Comment read before a write has `videoId` and `status` `null`.

## Replying

`yt comment reply <comment> <text> --account <channel>` posts `<text>` as the Channel and prints the new reply. YouTube threads are one level deep: a reply to a reply goes into the same thread, under its top-level Comment, so the new reply's `parentId` is the top-level Comment. `--dry-run` prints `{ replyTo, text }`, the Comment answered and the text.

YouTube refuses an empty or too long text, or invalid custom emoji, with `YOUTUBE_INVALID_VALUE` (exit 2). A thread the Channel may not reply to (`operationNotSupported`), a private parent Comment (`parentCommentIsPrivate`), a Video whose Comments are off (`commentsDisabled`) and a Google account YouTube does not accept for Comments (`ineligibleAccount`) fail `YOUTUBE_FORBIDDEN` (exit 5).

## Moderating

`yt comment moderate <comment> --publish --account <channel>` clears a Held Comment for viewers. `--reject` hides a Comment and its replies from viewers. `--ban-author`, only with `--reject`, also rejects every Comment its author posts on the Channel from then on. Exactly one of `--publish` or `--reject` is required; `--ban-author` without `--reject` fails `INVALID_INPUT` (exit 2) before any request. Nothing is rejected or banned unless the flag says so. The Comment is printed with the status it now has.

A reject is undone with `--publish`. A ban is not: the API has no unban, so `yt` cannot lift it; the user lifts it in YouTube Studio. Ban an author only when the user asked for it.

`--dry-run` prints `{ comment, moderation }`: the Comment, and `moderation`, `{ to: "published" }` or `{ to: "rejected", banAuthor }`.

Reject with care: `yt` cannot tell from the Comment whether it is held or published, so take its status from `comment list`. A `comment list --held` entry with `status: null` may be a published top-level Comment standing in for a held reply `yt` never saw ([comments.md](comments.md#listing-comments)): reject it, or ban its author, only when the user asked to hide that Comment.

Only Comments on the Channel's own Videos can be moderated; YouTube refuses others with `forbidden` as `YOUTUBE_FORBIDDEN` (exit 5). YouTube moderates the Channel's own Comments too.

## Deleting

`yt comment delete <comment> --confirm <comment> --account <channel>` deletes one of the Channel's own Comments for good and prints it. Without `--confirm` it fails `CONFIRMATION_REQUIRED` (exit 2); `--dry-run` prints `{ delete }`, the Comment, and the call with `--confirm`.

A Comment by anyone else fails `COMMENT_NOT_OWN` (exit 5) before any write: only the Channel's own Comments can be deleted. To hide a viewer's Comment, the hint gives the call to reject it, `yt comment moderate <comment> --reject` with the delete's `--account`, left out only under `YT_TOKEN`.
