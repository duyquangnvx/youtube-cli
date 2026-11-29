# Reading Videos

`yt video list` pages through a Channel's Videos and `yt video get <id>` reads one Video in full. Both are reads: `--account` may be left out when one Channel is signed in ([sign-in.md](sign-in.md#naming-a-channel)). Shorts are ordinary Videos here; YouTube marks nothing that tells them apart.

## Privacy and Scheduled Videos

Every Video has a `privacy` of `public`, `unlisted`, `private` or `scheduled`.

- `scheduled` is a Scheduled Video: a private Video that was never published, which YouTube makes public at `scheduledAt`. It has no `publishedAt`.
- Any other Video has `publishedAt` and no `scheduledAt`. `publishedAt` is YouTube's publish time: when the Video was made public, or when it was uploaded if it has never been public.

Viewers see neither a `private` nor a `scheduled` Video.

## Listing

`yt video list` lists every Video the Channel uploaded, newest first, private and Scheduled ones included. Each entry holds `id`, `title`, `privacy`, `publishedAt` or `scheduledAt`, `durationSeconds` and `viewCount`.

- It pages with `--limit` (50 by default) and `--cursor`. While more Videos remain, the last stderr line is `{"next":{"command":"...","cursor":"..."}}`: run that command for the next page, with any `--limit`. On the last page there is no `next` line.
- A cursor is `yt`'s own: it marks the place after the last upload read and works only for the Channel it came from; any other, YouTube's page tokens included, fails `INVALID_CURSOR` (exit 2). A cursor whose page YouTube has since dropped fails `YOUTUBE_INVALID_VALUE` with `details.reason` `invalidPageToken`: list again without `--cursor`.
- `--privacy public|unlisted|private|scheduled` keeps only those Videos. `--privacy private` leaves out Scheduled Videos; ask for `scheduled` to see them.
- With `--privacy`, a page holds the matching Videos among the `--limit` uploads it read, so it can hold fewer than `--limit`, or none, while `next` still names a page. Keep following `next` until it is gone before saying a Channel has no such Video.
- A call costs 1 unit of the daily quota, plus 2 for each of YouTube's pages of 50 uploads it reads: 3 for a `--limit` of 50 or less that stays within one of them. A large `--limit` reads a whole Channel in fewer calls.

## One Video

`yt video get <id>` returns the Video's `title`, `description`, `tags`, `categoryId`, `language` (of the title and description) and `audioLanguage`, `privacy`, `publishedAt` or `scheduledAt`, `madeForKids` (`null` until YouTube has decided, as just after the Video was uploaded), `durationSeconds`, `viewCount`, `likeCount`, `commentCount`, `uploadStatus` and `processingStatus`. It costs 1 unit.

- `null` means YouTube reports no value: a language never set, likes the Channel hides, comments that are off, or processing YouTube does not report.
- `durationSeconds` is 0 until YouTube has processed the upload.
- `uploadStatus` is `uploaded` while YouTube still processes it, then `processed`, or `failed`, `rejected` or `deleted`. `processingStatus` is `processing`, `succeeded`, `failed` or `terminated`.

| Code                | Exit | What to do                                                                                                                   |
| ------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------- |
| `YOUTUBE_NOT_FOUND` | 3    | No Video has that id, or it is not this Channel's to see. `details.id` holds the id. Check it, or find it with `video list`. |
| `INVALID_INPUT`     | 2    | The id holds a character a Video id cannot (only letters, digits, `-` and `_`). Pass one id per call.                        |
| `CHANNEL_NOT_FOUND` | 3    | From `video list`: YouTube knows no Channel for the sign-in, as in [sign-in.md](sign-in.md#naming-a-channel).                |

Other refusals are in the [README's table](README.md#when-youtube-refuses-a-call).
