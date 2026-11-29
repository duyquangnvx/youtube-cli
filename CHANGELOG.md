# Changelog

What changed in each release of `@duyquangnvx/youtube-cli`, newest first. Each change lands under `## Unreleased` as it merges, grouped under `### Added`, `### Changed`, `### Fixed` or `### Removed`. A breaking change starts with `**Breaking:**` and says what callers must change. A release turns `## Unreleased` into `## vX.Y.Z (YYYY-MM-DD)`.

## Unreleased

### Added

- `yt auth login`, `yt auth status` and `yt auth logout`: sign a Channel in through Google in the browser with every scope `yt` needs, list the signed-in Channels by handle, id and token expiry, and revoke and forget one. The OAuth client comes from `YT_CLIENT_ID` and `YT_CLIENT_SECRET`.
- `yt channel get`: a Channel's id, handle, title, subscriber count, Video count and total views.
