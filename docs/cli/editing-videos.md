# Editing and deleting Videos

`yt video update <id>` changes a Video's metadata, privacy and schedule, `yt video thumbnail set <id> <image>` replaces its thumbnail, and `yt video delete <id>` deletes it. All three change the Channel, so each needs `--account` naming it ([sign-in.md](sign-in.md#naming-a-channel)), and each takes `--dry-run`. Shorts are ordinary Videos here.

## Updating

`yt video update <id>` changes only the fields passed and keeps every other one as it is: `--title`, `--description` (`""` clears it), `--tags` (replaces every tag; `'[]'` clears them), `--category` (YouTube's numeric category id), `--language` (of the title, description and audio, as in `video upload`), `--made-for-kids` or `--no-made-for-kids`, and `--privacy public|unlisted|private`. It returns the Video as [`video get`](videos.md#one-video) does.

- `--dry-run` prints `{"id","changes"}` and writes nothing. Each field whose value changes has `{"from","to"}`. A field passed with the value it already has is left out. `--language` shows as both `language` and `audioLanguage`. Privacy and schedule appear together under `changes.schedule`: `from` is the Video's `{"privacy","publishedAt"}` or `{"privacy":"scheduled","scheduledAt"}`, and `to` is `{"privacy"}` or `{"privacy":"scheduled","scheduledAt"}`.
- When nothing changes, `changes` is `{}`, stderr says there is nothing to write, and the call writes nothing and returns the Video as it is.
- It costs 52 units of the daily quota: it reads the Video, then reads it again and writes it back whole with the changed fields, since YouTube clears whatever a write leaves out. A `--dry-run` costs 1, and a call that changes nothing costs 2.
- YouTube may set the audio language on its own when a Video is updated: an update that did not pass `--language` once left `audioLanguage` at `en-US`. For a Channel whose Videos are not in English, such as a Vietnamese one, pass `--language vi` on the first update, then check `language` and `audioLanguage` in the answer. `yt` re-sends an audio language that is already set, unchanged.

## Scheduling

- `--publish-at <ISO time with offset>` schedules a private Video, or reschedules a Scheduled Video. The time must be in the future. The Video stays private until then, so `--privacy` other than `private` cannot go with it.
- `--unschedule` drops a Scheduled Video's schedule; it stays private unless `--privacy` says otherwise.
- On a Scheduled Video, `--privacy public` or `unlisted` publishes it now and drops the schedule. `--privacy private` alone keeps the schedule.
- Only a private Video that has never been published can be scheduled. A public or unlisted Video fails before anything is written. A private Video that was public once looks like any private Video to `yt`, so YouTube refuses it instead (`invalidPublishAt`), or saves the Video without the publish time. All of these fail `YOUTUBE_SCHEDULE_INVALID`. In the last case the other changes were saved: check the Video with `video get`.

## Thumbnails

`yt video thumbnail set <id> <image>` replaces the Video's thumbnail with a JPEG or PNG file of at most 50 MB, told apart by its content rather than its name. It returns `{"id","url","width","height"}` of the largest size YouTube made, and costs 50 units.

- YouTube lets only a verified Channel set custom thumbnails. On any other it fails `YOUTUBE_FORBIDDEN` ("doesn't have permissions to upload and set custom video thumbnails"): tell the user to verify the Channel at <https://www.youtube.com/verify>.
- Set a Short's thumbnail once `video get` shows `processingStatus: "succeeded"`; YouTube may not apply one sent earlier.

## Deleting

`yt video delete <id> --confirm <id>` deletes the Video for good, with its Comments and Insights, and returns the Video as it was. `--dry-run` shows which Video it would delete and the call that deletes it. Without `--confirm`, or with another id, it fails and deletes nothing. It costs 51 units.

| Code                       | Exit | What to do                                                                                                                                                                               |
| -------------------------- | ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `YOUTUBE_NOT_FOUND`        | 3    | No Video has that id on this Channel. `details.id` holds it. Check it with `video list`.                                                                                                 |
| `YOUTUBE_SCHEDULE_INVALID` | 2    | The Video was already published, so a schedule cannot apply. `details.privacy` says why when `yt` caught it before writing; `details.publishAt` when YouTube saved the Video without it. |
| `PUBLISH_AT_PAST`          | 2    | `--publish-at` is not in the future. Give a later time with its offset.                                                                                                                  |
| `VIDEO_NOT_SCHEDULED`      | 2    | `--unschedule` on a Video that has no schedule. Nothing to drop.                                                                                                                         |
| `THUMBNAIL_INVALID`        | 2    | The image is not a JPEG or PNG, or is over 50 MB. Export it as `.jpg` or `.png`.                                                                                                         |
| `INVALID_INPUT`            | 2    | No field to change was passed, or `--publish-at` was passed with `--unschedule` or with `--privacy public`/`unlisted`.                                                                   |
| `CONFIRMATION_REQUIRED`    | 2    | From `video delete`: repeat the id as `--confirm <id>`.                                                                                                                                  |
| `CONFIRMATION_MISMATCH`    | 2    | From `video delete`: `--confirm` names another id.                                                                                                                                       |

Other refusals are in the [README's table](README.md#when-youtube-refuses-a-call).
