# Changelog

What changed in each release of `@duyquangnvx/youtube-cli`, newest first. Each change lands under `## Unreleased` as it merges, grouped under `### Added`, `### Changed`, `### Fixed` or `### Removed`. A breaking change starts with `**Breaking:**` and says what callers must change. A release turns `## Unreleased` into `## vX.Y.Z (YYYY-MM-DD)`.

## Unreleased

### Added

- `yt auth login`, `yt auth status` and `yt auth logout`: sign a Channel in through Google in the browser with every scope `yt` needs, list the signed-in Channels by handle, id and token expiry, and revoke and forget one. The OAuth client comes from `YT_CLIENT_ID` and `YT_CLIENT_SECRET`.
- `yt channel get`: a Channel's id, handle, title, subscriber count, Video count and total views. On a terminal it prints them as three lines of text.
- `yt video list` and `yt video get <id>`: page through a Channel's Videos with id, title, privacy, publish or scheduled time, duration and views, filtered with `--privacy public|unlisted|private|scheduled`, and read one Video's full metadata, statistics and processing status. A Scheduled Video has `privacy: "scheduled"` and `scheduledAt` in place of `publishedAt`; an unknown id fails `YOUTUBE_NOT_FOUND`.
- A call YouTube refuses fails with a code for Google's reason, `details.reason` holding it: `YOUTUBE_NOT_FOUND` (exit 3), `YOUTUBE_FORBIDDEN` (exit 5), `YOUTUBE_SCOPE_MISSING` (exit 5, log in again allowing every permission), `YOUTUBE_INVALID_VALUE` (exit 2), `YOUTUBE_SCHEDULE_INVALID` (exit 2), `RATE_LIMITED` (exit 4), and `QUOTA_EXCEEDED` (exit 4) with `details.retryAt` at the next midnight Pacific Time, when the daily quota resets. A reason `yt` does not map fails `YOUTUBE_REFUSED` (exit 1).
- `--account` takes a Channel handle in any case, so `--account @NgonTinhTruyen2025` names the signed-in `@ngontinhtruyen2025`. A `--account` that names no signed-in Channel fails `ACCOUNT_NOT_FOUND` (exit 2), listing the signed-in Channels by handle and id, in `details.accounts` too.
- `yt playlist list`, `get`, `create`, `update` and `delete`: list a Channel's Playlists with privacy and item count, list a Playlist's items in order with positions and Videos (both paged with a Cursor), create a Playlist (private unless `--privacy` says otherwise), change only the title, description or privacy passed, and delete one with `--confirm <id>`. Each write takes `--dry-run`.
- `yt insight channel`, `yt insight video <id>` and `yt insight top`: views, watch time, average view duration, subscribers gained and lost, likes, comments and shares over a period from `--from` to `--to`, as one total or `--by day`, and the top Videos by views or watch time. `--revenue` adds estimated revenue, ad revenue and CPM, and on a Channel that is not monetised answers `revenue: null` with `revenueReason: "notMonetised"`.
