# Playlists

A Playlist is an ordered list of Videos on a Channel. Each position in it is a Playlist item, which holds one Video; a Video can appear in a Playlist more than once. Every command here names the Channel with `--account` ([sign-in.md](sign-in.md#naming-a-channel)); `create`, `update` and `delete` must name it.

## Find a Playlist

`yt playlist list` lists the Channel's Playlists, each with `id`, `title`, `description`, `privacy` (`public`, `unlisted` or `private`) and `itemCount`.

`yt playlist get <id>` lists a Playlist's Playlist items in order. Each has its own `id` (the Playlist item, not the Video), `playlistId`, `position` counting from 0, `videoId` and the Video's `title`. A Video the Channel can no longer see shows as `Deleted video` or `Private video`.

Both are List Commands: they return up to `--limit` entries (50 by default), and while more remain the last stderr line is `{"next":{"command":"...","cursor":"..."}}`. Run `next.command` as it is for the next page. A `--cursor` YouTube does not know fails `YOUTUBE_INVALID_VALUE` with `details.reason` `invalidPageToken`.

## Create, change and delete

- `yt playlist create --title <title> [--description <text>] [--privacy public|unlisted|private]` creates a Playlist and returns it. With no `--privacy` it is private.
- `yt playlist update <id>` changes `--title`, `--description` or `--privacy`, at least one of them. Every field not passed is kept as it is, the Playlist's language included. `--description ""` clears the description.
- `yt playlist delete <id> --confirm <id>` deletes the Playlist and returns what it was. Its Videos stay on the Channel. Without `--confirm`, or with one naming another Playlist, it fails `CONFIRMATION_REQUIRED` or `CONFIRMATION_MISMATCH` (exit 2) and changes nothing.

Every one takes `--dry-run`, which changes nothing. It prints what would happen: for `update`, `changes` gives each field passed with its `from` and `to`, and `send` what would be sent. The last stderr line names the call that makes the change; for `delete` it carries the `--confirm`.

`PLAYLIST_NOT_FOUND` (exit 3) means the Channel has no Playlist with that id: list the Playlists again. `YOUTUBE_FORBIDDEN` with `details.reason` `playlistForbidden` means the Playlist is not the Channel's to change.

Each create, update or delete costs YouTube about 50 units of the day's 10,000; a list or get page costs 1.
