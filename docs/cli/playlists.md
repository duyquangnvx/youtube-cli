# Playlists

A Playlist is an ordered list of Videos on a Channel. Each position in it is a Playlist item, which holds one Video; a Video can appear in a Playlist more than once. Every command here names the Channel with `--account` ([sign-in.md](sign-in.md#naming-a-channel)); `create`, `update` and `delete` must name it.

## Find a Playlist

`yt playlist list` lists the Channel's Playlists, each with `id`, `title`, `description`, `privacy` (`public`, `unlisted` or `private`) and `itemCount`.

`yt playlist get <id>` lists a Playlist's Playlist items in order. Each has its own `id` (the Playlist item, not the Video), `playlistId`, `position` counting from 0, `videoId` and the Video's `title`.

Both are List Commands: they return up to `--limit` entries (50 by default), and while more remain the last stderr line is `{"next":{"command":"...","cursor":"..."}}`. Run `next.command` as it is for the next page. A `--cursor` YouTube does not know fails `YOUTUBE_INVALID_VALUE` with `details.reason` `invalidPageToken`.

## Create, change and delete

- `yt playlist create --title <title> [--description <text>] [--privacy public|unlisted|private]` creates a Playlist and returns it. With no `--privacy` it is private.
- `yt playlist update <id>` changes `--title`, `--description` or `--privacy`, at least one of them. Every field not passed is kept as it is, the Playlist's language included. `--description ""` clears the description.
- `yt playlist delete <id> --confirm <id>` deletes the Playlist and returns what it was. Its Videos stay on the Channel. Without `--confirm`, or with one naming another Playlist, it fails `CONFIRMATION_REQUIRED` or `CONFIRMATION_MISMATCH` (exit 2) and changes nothing.

Every one takes `--dry-run`, which changes nothing. It prints what would happen: for `create` the fields it would send, for `update` `{id, changes}`, where `changes` gives each field passed with its `from` and `to`, and for `delete` the Playlist it would delete. The last stderr line names the call that makes the change; for `delete` it carries the `--confirm`.

`get`, `update` and `delete` act only on the Channel's own Playlists. `PLAYLIST_NOT_FOUND` (exit 3) means the Channel named with `--account` has no Playlist with that id: YouTube knows none, or the Playlist belongs to another Channel. A dry run fails the same way, so it never promises a change the real run cannot make. List the Channel's Playlists again, or check `--account`. `YOUTUBE_FORBIDDEN` (exit 5) with `details.reason` `playlistForbidden` means YouTube refused the change itself.

Each create, update or delete costs about 50 units of YouTube's 10,000 a day, and each read costs 1. A `list` page is 1 read. The other commands first read the Playlist to check that it is the Channel's own, and under `YT_TOKEN` (see [sign-in.md](sign-in.md)) each such check also reads the Channel:

| Command        | Reads | Under `YT_TOKEN` | Write    |
| -------------- | ----- | ---------------- | -------- |
| `list`, a page | 1     | 1                |          |
| `get`, a page  | 2     | 3                |          |
| `update`       | 2     | 4                | about 50 |
| `delete`       | 1     | 2                | about 50 |

`create --dry-run` reads nothing. `delete --dry-run` makes the same reads as `delete` and no write, and `update --dry-run` reads once (2 under `YT_TOKEN`): `update` reads a second time only when it writes.
