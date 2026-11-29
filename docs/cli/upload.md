# Uploading a Video

`yt video upload <file> --title <title> --no-made-for-kids --account <channel>` uploads a video file as a new Video on the Channel and prints the new Video as `{"id","url","title","privacy","publishedAt","uploadStatus"}`, with `privacy` and its time as [`video get`](videos.md) gives them: a Scheduled Video has `privacy: "scheduled"` and `scheduledAt` in place of `publishedAt`. YouTube lets a Channel upload only so many Videos a day, so check the call with `--dry-run` first: it prints the file and the Video that would be created, and sends nothing.

## What to pass

- `--account` is required, even with one Channel signed in.
- `--made-for-kids` or `--no-made-for-kids` is required. It is a legal declaration, which also turns off personalised ads and Comments on the Video: ask the user, never pick one yourself.
- `--title` is required, up to 100 characters. `--description`, `--tags`, `--category` (a category id such as `22`) and `--language` (such as `vi`, used for the title, description and audio) are optional.
- `--privacy` is `public`, `unlisted` or `private`, and `private` when left out.
- `--publish-at <ISO time>` makes it a Scheduled Video: private until that time, when YouTube makes it public. Give the time with its offset, such as `2026-12-01T19:00:00+07:00`, and leave `--privacy` out.
- `--input @chapter.json` takes the same fields as JSON, such as `{"title":"Chapter 2","tags":["audiobook"],"madeForKids":false,"publishAt":"2026-12-01T19:00:00+07:00"}`. Flags given beside it override its fields.

## What the result means

`uploadStatus` is `uploaded` while YouTube still processes the new Video; it later becomes `processed`, or `failed` or `rejected`. `url` plays the Video once it is processed. Run `yt video get <id>` for the rest of its metadata, such as whether YouTube treats it as made for kids.

`yt` sends the file in parts. Within the same call it resumes when the connection drops or YouTube briefly fails, waits as long as YouTube asks, and starts over once if YouTube forgot the upload session.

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

Any other refusal is in [README.md](README.md#when-youtube-refuses-a-call).
