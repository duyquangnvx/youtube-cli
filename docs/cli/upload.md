# Uploading a Video

`yt video upload <file> --title <title> --no-made-for-kids --account <channel>` uploads a video file as a new Video on the Channel and prints the new Video as `{"id","url","title","privacy","publishedAt","uploadStatus"}`, with `privacy` and its time as [`video get`](videos.md) gives them: a Scheduled Video has `privacy: "scheduled"` and `scheduledAt` in place of `publishedAt`. YouTube lets a Channel upload only so many Videos a day, so check the call with `--dry-run` first: it prints the file and the Video that would be created, and changes nothing. It sends nothing either, except with `--playlist`, when it reads the Playlist to check it.

## What to pass

- `--account` is required, even with one Channel signed in.
- `--made-for-kids` or `--no-made-for-kids` is required. It is a legal declaration, which also turns off personalised ads and Comments on the Video: ask the user, never pick one yourself.
- `--title` is required, up to 100 characters. `--description`, `--tags`, `--category` (a category id such as `22`) and `--language` (such as `vi`, used for the title, description and audio) are optional.
- `--privacy` is `public`, `unlisted` or `private`, and `private` when left out.
- `--publish-at <ISO time>` makes it a Scheduled Video: private until that time, when YouTube makes it public. Give the time with its offset, such as `2026-12-01T19:00:00+07:00`, and leave `--privacy` out.
- `--thumbnail <image>` sets the Video's thumbnail, a JPEG or PNG of at most 50 MB, once it is created, and `--playlist <id>` adds it to one of the Channel's Playlists. See [Thumbnail and Playlist](#thumbnail-and-playlist).
- `--input @chapter.json` takes the same fields as JSON, such as `{"title":"Chapter 2","tags":["audiobook"],"madeForKids":false,"publishAt":"2026-12-01T19:00:00+07:00"}`. Flags given beside it override its fields.

## What the result means

`uploadStatus` is `uploaded` while YouTube still processes the new Video; it later becomes `processed`, or `failed` or `rejected`. `url` plays the Video once it is processed. Run `yt video get <id>` for the rest of its metadata, such as whether YouTube treats it as made for kids.

With `--thumbnail` the result also has `thumbnail`, the `{"url","width","height"}` of the largest size YouTube made, and with `--playlist` it has `playlistItem` as [`playlist item add`](playlists.md) returns it.

`yt` sends the file in parts. Within the same call it resumes when the connection drops or YouTube briefly fails, waits as long as YouTube asks, and starts over once if YouTube forgot the upload session.

## Thumbnail and Playlist

`--thumbnail` and `--playlist` are steps that run once YouTube has created the Video, thumbnail first. Before the upload starts, `yt` checks that the image is a JPEG or PNG of at most 50 MB and that the Playlist is the Channel's own, so a wrong input fails before it spends one of the Channel's daily uploads; `--dry-run` shows both. A Playlist made moments ago can still fail `PLAYLIST_NOT_FOUND` here, because YouTube does not show it yet: run the same call again in a few seconds.

Each costs daily quota on top of the upload's: checking the Playlist costs 1 unit, or 2 under `YT_TOKEN` (it also reads the Channel, as in [playlists.md](playlists.md)), on `--dry-run` too. Setting the thumbnail costs 50, and adding the Playlist item 50.

A step that fails after the Video exists fails the call `UPLOAD_UNFINISHED` (exit 1), and the other step still runs. `details.video` is the new Video as a successful upload prints it, and `details.failed` lists each step that failed as `{"step","code","message","hint","details"?,"finish"}`:

- `step` is `thumbnail` or `playlist`.
- `code`, `message` and `details` are that step's own error, such as `details.retryAt` for `QUOTA_EXCEEDED`. `hint` replaces the step error's own hint, which would say to re-run "the same call": it says when to run `finish`, never the upload.
- `finish` is the call that does that step alone, also named in the hint. It names every value by its flag (`--id`, `--video`), so an id that starts with `-` stays a value. It names `--account` only when the upload did.

Do not run the upload again, as it would upload a second copy: fix what `code` says, wait until `details.retryAt` when it is set, then run `finish`.

`YOUTUBE_FORBIDDEN` on the thumbnail step usually means the Channel is not verified, as YouTube sets custom thumbnails only on a verified Channel: tell the user to verify it at <https://www.youtube.com/verify>. Until then the Video keeps the thumbnail YouTube picks. The other codes are in [editing-videos.md](editing-videos.md#when-it-fails), [playlists.md](playlists.md) and [README.md](README.md#when-youtube-refuses-a-call).

## Uploading an audiobook's chapters

`yt` knows nothing of books: an audiobook is one Playlist with one Video per chapter, uploaded one `video upload` call at a time.

1. Find the book's Playlist with `yt playlist list --account <channel>`, or create it with `yt playlist create --title <book> --account <channel>` once the user agrees. A Playlist made moments ago may fail `PLAYLIST_NOT_FOUND` for a few seconds.
2. For each chapter, write its metadata to a JSON file, such as `{"title":"Book: Chapter 2","description":"...","tags":["audiobook"],"language":"vi","madeForKids":false,"publishAt":"2026-12-01T19:00:00+07:00"}`. Ask the user for `madeForKids` and the release times; spread `publishAt` as they say, each in the future.
3. Run every chapter's call with `--dry-run`, `yt video upload <file> --input @<chapter>.json --playlist <playlist> --account <channel> --dry-run`, show the user the whole batch, and wait for their approval.
4. Upload the chapters in order, one call at a time, each as its dry run named it. `--playlist` adds each Video at the Playlist's end, so chapters uploaded in order land in order. Stop at the first failure and act on its code below: on `UPLOAD_UNFINISHED` run its `finish` calls, on `UPLOAD_UNCONFIRMED` look for the chapter in `yt video list` before uploading it again, and on `UPLOAD_LIMIT_REACHED` or `QUOTA_EXCEEDED` tell the user which chapters are left and when they can go.
5. Check the order with `yt playlist get <playlist>` a little after the last upload, and put a chapter in place with `yt playlist item move <item> --position <n>` ([playlists.md](playlists.md#add-move-and-remove-playlist-items)).

## When it fails

| Code                                 | Exit | What to do                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------ | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INVALID_INPUT`                      | 2    | The message names the flag: a missing made-for-kids declaration, a `--publish-at` that is not an ISO time with offset, or `--publish-at` with a privacy other than private. Nothing was sent.                                                                                                                                                                  |
| `PUBLISH_AT_PAST`                    | 2    | `--publish-at` is not in the future. Ask the user for a new time. Nothing was sent.                                                                                                                                                                                                                                                                            |
| `FILE_NOT_FOUND`, `VIDEO_FILE_EMPTY` | 2    | Check the path. Nothing was sent.                                                                                                                                                                                                                                                                                                                              |
| `UNAVAILABLE`                        | 4    | The connection kept failing before the whole file was sent, so no Video was created. Run the same call again; it sends the file from the start.                                                                                                                                                                                                                |
| `UPLOAD_STALLED`                     | 4    | YouTube kept answering without taking more of the file, so no Video was created. Run the same call again; it sends the file from the start.                                                                                                                                                                                                                    |
| `UPLOAD_UNCONFIRMED`                 | 1    | The whole file was sent but YouTube's answer was lost, so the Video may exist. Before running the call again, look for its title in `yt video list` with the same `--account` and the privacy the hint names: `--privacy scheduled` for a `--publish-at` call, otherwise the `--privacy` asked for (`private` by default). A second run uploads a second copy. |
| `UPLOAD_LIMIT_REACHED`               | 4    | The Channel has uploaded as many Videos as YouTube allows for now; [Google says to try again in 24 hours](https://support.google.com/youtube/answer/10383400). Tell the user, and run the same call again after `details.retryAt`, 24 hours on.                                                                                                                |
| `YOUTUBE_SCHEDULE_INVALID`           | 2    | YouTube refused the publish time, as when it passed while the file was being sent. Ask for a later time.                                                                                                                                                                                                                                                       |
| `THUMBNAIL_INVALID`                  | 2    | The `--thumbnail` image is not a JPEG or PNG, or is over 50 MB. Export it as `.jpg` or `.png`. Nothing was sent.                                                                                                                                                                                                                                               |
| `PLAYLIST_NOT_FOUND`                 | 3    | The Channel has no Playlist with the `--playlist` id, or YouTube does not show a new one yet. Check it with `yt playlist list`, or run the same call again in a few seconds. Nothing was sent.                                                                                                                                                                 |
| `UPLOAD_UNFINISHED`                  | 1    | The Video exists, but its thumbnail or Playlist step failed. Do not run the upload again; finish with `details.failed[].finish`, as [Thumbnail and Playlist](#thumbnail-and-playlist) says.                                                                                                                                                                    |

Any other refusal is in [README.md](README.md#when-youtube-refuses-a-call).
