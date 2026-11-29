# yt

`yt` manages the user's YouTube Channels through the YouTube Data and Analytics APIs. It acts as one Channel per call, named with `--account` by its handle or its id.

`yt --help` lists the commands and the output format. `yt <command> --help` gives a command's flags, examples and Error Codes. `yt --schema` gives every input and output as JSON Schema. Read them instead of guessing a flag or a field.

## Every call

- Piped, a success prints JSON on stdout. Under `2>&1` the last stderr line comes first, so keep stdout and stderr apart when you parse.
- A failure prints nothing on stdout. The last stderr line is the Error Line, `{"error":{"code","message","hint","details","retryable"}}`. Do what its `hint` says. The exit code gives its class:

  | Exit | Class      | What to do                                                                                                                                              |
  | ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | 2    | usage      | Fix the call: the message names the flag or the value. `ACCOUNT_REQUIRED` and `ACCOUNT_NOT_FOUND` list the signed-in Channels to pick from.             |
  | 3    | not found  | The id is wrong, or the object was deleted or is not the Channel's to see. List again.                                                                  |
  | 4    | retryable  | YouTube is rate limiting, out of quota or briefly unavailable. Wait until `details.retryAt` when it is set, then run the same call again.               |
  | 5    | permission | The Channel is not signed in, its sign-in is gone ([sign-in.md](sign-in.md)), or YouTube does not let it do this: tell the user what the message names. |
  | 1    | failure    | Report the message. When YouTube refused the call, `details` holds its reason.                                                                          |

## When YouTube refuses a call

`details` holds YouTube's HTTP code as `httpCode` and Google's reason as `reason`, and the message quotes what Google said.

| Code                       | Exit | What it means and what to do                                                                                                                                                                                                                                                |
| -------------------------- | ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `YOUTUBE_NOT_FOUND`        | 3    | No such Channel, Video, Playlist, Comment or other object, or the Channel cannot see it. Check the id, list again.                                                                                                                                                          |
| `YOUTUBE_FORBIDDEN`        | 5    | YouTube does not let this Channel do it, as when the Video's comments are off or the Channel or its Google identity is closed or suspended. Tell the user; logging in again does not change it.                                                                             |
| `YOUTUBE_SCOPE_MISSING`    | 5    | The Channel's sign-in lacks a permission the call needs (`insufficientPermissions`), as when a box was unticked at Google's consent. Ask the user to log the Channel in again and allow every permission ([sign-in.md](sign-in.md)), then run the same call again.          |
| `YOUTUBE_INVALID_VALUE`    | 2    | YouTube rejected a value the call passed, such as a title, tags, a category, a position in a Playlist, a privacy setting, or a language or region code. Fix the value the message names.                                                                                    |
| `YOUTUBE_SCHEDULE_INVALID` | 2    | YouTube cannot apply the publish time (`invalidPublishAt`). A schedule needs a time in the future, on a private Video that has never been published.                                                                                                                        |
| `QUOTA_EXCEEDED`           | 4    | The day's YouTube quota of `yt`'s OAuth client is spent, for every Channel. It resets at midnight Pacific Time, which `details.retryAt` holds: tell the user, and run the same call again after it. Do not retry before.                                                    |
| `UPLOAD_LIMIT_REACHED`     | 4    | The Channel has uploaded as many Videos as YouTube allows in 24 hours (`uploadLimitExceeded`); [Google says to try again in 24 hours](https://support.google.com/youtube/answer/10383400). Tell the user, and run the same call again after `details.retryAt`, 24 hours on. |
| `RATE_LIMITED`             | 4    | YouTube is turning calls away for coming too fast (`rateLimitExceeded`, `userRateLimitExceeded`). Wait, then run the same call again; send calls one at a time.                                                                                                             |
| `UNAVAILABLE`              | 4    | YouTube could not be reached or is briefly down. Run the same call again, after `details.retryAt` when it is set.                                                                                                                                                           |
| `YOUTUBE_REFUSED`          | 1    | A refusal `yt` does not map. Report the message and `details.reason`.                                                                                                                                                                                                       |
| `YOUTUBE_INVALID`          | 1    | YouTube answered with a body `yt` cannot read. Report the message.                                                                                                                                                                                                          |

## Tasks

- [sign-in.md](sign-in.md): sign a Channel in, list the signed-in Channels, name one with `--account`, and sign one out.
- [videos.md](videos.md): page through a Channel's Videos, filter them by privacy or to Scheduled Videos, and read one Video in full.
- [playlists.md](playlists.md): list a Channel's Playlists, read a Playlist's items in order, create, change or delete a Playlist, and add, move or remove its Playlist items.
- [insights.md](insights.md): read a Channel's, a Video's and the top Videos' Insights over a period, by day, with revenue once the Channel is monetised.
- [upload.md](upload.md): upload a video file as a Video, private by default, or schedule it with `--publish-at`, and upload an audiobook's chapters into its Playlist.
- [editing-videos.md](editing-videos.md): change a Video's metadata, privacy and schedule, replace its thumbnail, and delete it.
- [comments.md](comments.md): list a Channel's or a Video's Comments, Held Comments and those not yet answered, and read a Comment's replies.
- [answering-comments.md](answering-comments.md): reply to a Comment as the Channel, publish or reject a Comment and ban its author, and delete the Channel's own Comments.

## Workflows

- An audiobook's chapters: one `yt video upload` per chapter into the book's Playlist, then `yt playlist item move` to fix the order ([upload.md](upload.md#uploading-an-audiobooks-chapters)).
- Releasing a Video later: upload it with `--publish-at` ([upload.md](upload.md#what-to-pass)), see what is queued with `yt video list --privacy scheduled` ([videos.md](videos.md#listing)), and move or drop a schedule with `yt video update` ([editing-videos.md](editing-videos.md#scheduling)).
- Working the review queue: `yt comment list --held` ([comments.md](comments.md#listing-comments)), then `yt comment moderate` ([answering-comments.md](answering-comments.md#moderating)).
- Answering viewers: `yt comment list --unanswered` and `yt comment replies` ([comments.md](comments.md)), then `yt comment reply` ([answering-comments.md](answering-comments.md#replying)).
- Reporting on a Channel: `yt channel get` for its totals ([sign-in.md](sign-in.md)), and `yt insight channel` and `yt insight top` over a period ([insights.md](insights.md#commands)).
