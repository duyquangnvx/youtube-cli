# Playlists

A Playlist is an ordered list of Videos on a Channel. Each position in it is a Playlist item, which holds one Video; a Video can appear in a Playlist more than once. Every command here names the Channel with `--account` ([sign-in.md](sign-in.md#naming-a-channel)); `create`, `update`, `delete` and every `item` command must name it.

## Find a Playlist

`yt playlist list` lists the Channel's Playlists, each with `id`, `title`, `description`, `privacy` (`public`, `unlisted` or `private`) and `itemCount`.

`yt playlist get <id>` lists a Playlist's Playlist items in order. Each has its own `id` (the Playlist item, not the Video), `playlistId`, `position` counting from 0, `videoId` and the Video's `title`.

Both are List Commands: they return up to `--limit` entries (50 by default), and while more remain the last stderr line is `{"next":{"command":"...","cursor":"..."}}`. Run `next.command` as it is for the next page, with any `--limit`. A cursor is `yt`'s own and works only for the command and Channel it came from, and for `playlist get` the same Playlist; any other fails `INVALID_CURSOR` (exit 2). A cursor whose page YouTube has since dropped fails `YOUTUBE_INVALID_VALUE` with `details.reason` `invalidPageToken`.

## Create, change and delete

- `yt playlist create --title <title> [--description <text>] [--privacy public|unlisted|private]` creates a Playlist and returns it. With no `--privacy` it is private.
- `yt playlist update <id>` changes `--title`, `--description` or `--privacy`, at least one of them. Every field not passed is kept as it is, the Playlist's language included. `--description ""` clears the description.
- `yt playlist delete <id> --confirm <id>` deletes the Playlist and returns what it was. Its Videos stay on the Channel. Without `--confirm`, or with one naming another Playlist, it fails `CONFIRMATION_REQUIRED` or `CONFIRMATION_MISMATCH` (exit 2) and changes nothing.

Every one takes `--dry-run`, which changes nothing. It prints what would happen: for `create` the fields it would send, for `update` `{id, changes}`, where `changes` gives each field passed with its `from` and `to`, and for `delete` the Playlist it would delete. The last stderr line names the call that makes the change; for `delete` it carries the `--confirm`.

## Add, move and remove Playlist items

Each command here acts on one Playlist item, because a Video can appear in a Playlist more than once. Take the Playlist item's `id` from `yt playlist get`: it is not the Video id.

- `yt playlist item add <playlist> <video> [--position n]` adds the Video at the Playlist's end, or at `--position` counting from 0, and returns the new Playlist item. A Video already in the Playlist is added again as a second Playlist item, as YouTube allows; check `playlist get` first to avoid that.
- `yt playlist item move <item> --position n` moves the Playlist item to position `n` and returns it. The items between its old and new place shift by one.
- `yt playlist item remove <item> --confirm <item>` takes the Playlist item out of its Playlist and returns what it was. The Video stays on the Channel, and other Playlist items holding the same Video stay too. Without `--confirm`, or with one naming another item, it fails `CONFIRMATION_REQUIRED` or `CONFIRMATION_MISMATCH` (exit 2) and changes nothing.

Each takes `--dry-run`: `add` prints the Playlist it would add to with the `videoId`, and the `position` when given, `move` prints `{item, position: {from, to}}`, and `remove` prints `{remove}` with the Playlist item it would remove.

`PLAYLIST_ITEM_NOT_FOUND` (exit 3) means YouTube knows no Playlist item with that id, or it was removed from its Playlist: run `yt playlist get` again for the current ids. A Playlist item in another Channel's Playlist fails `PLAYLIST_NOT_FOUND`, as below. A Video id YouTube does not know fails `YOUTUBE_NOT_FOUND` with `details.reason` `videoNotFound`. YouTube can also refuse the change itself, with `details.reason` saying why:

- `YOUTUBE_FORBIDDEN` (exit 5): `playlistContainsMaximumNumberOfVideos`, the Playlist is full; `playlistItemsNotAccessible`, the Channel may not change this Playlist's items.
- `YOUTUBE_INVALID_VALUE` (exit 2): `invalidPlaylistItemPosition`, a `--position` YouTube cannot use, such as one past the end; `manualSortRequired`, the Playlist is not sorted by hand, so leave out `--position` or set its order to manual on YouTube; `videoAlreadyInAnotherSeriesPlaylist`, the Video is already in another series Playlist; `playlistOperationUnsupported`, YouTube does not let this Playlist's items change, as with a Channel's uploads; `invalidResourceType`, YouTube cannot put this kind of id in a Playlist.

## Which Playlists

`get`, `update`, `delete` and the `item` commands act only on the Channel's own Playlists. `PLAYLIST_NOT_FOUND` (exit 3) means the Channel named with `--account` has no Playlist with that id: YouTube knows none, or the Playlist belongs to another Channel. A dry run fails the same way, so it never promises a change the real run cannot make. List the Channel's Playlists again, or check `--account`. For a Playlist itself, `YOUTUBE_FORBIDDEN` (exit 5) with `details.reason` `playlistForbidden` means YouTube refused the change. For its items, see the reasons above.

YouTube takes a few seconds to show a change everywhere. A Playlist or Playlist item made moments ago can still fail `PLAYLIST_NOT_FOUND` or `PLAYLIST_ITEM_NOT_FOUND`: run the same call again in a few seconds. And `playlist get` right after a write can still show the old state, such as the old order after an `item move`. The result to trust is the write's own output, such as the moved item with its new `position`, not an immediate `get`.

## Quota

Each write (`create`, `update`, `delete`, and `item add`, `move` or `remove`) costs about 50 units of YouTube's 10,000 a day, and each read costs 1. A `list` page is 1 read. The other commands first read the Playlist to check that it is the Channel's own (`item move` and `item remove` first read the Playlist item to find its Playlist), and under `YT_TOKEN` (see [sign-in.md](sign-in.md)) each such check also reads the Channel:

| Command        | Reads | Under `YT_TOKEN` | Write    |
| -------------- | ----- | ---------------- | -------- |
| `list`, a page | 1     | 1                |          |
| `get`, a page  | 2     | 3                |          |
| `update`       | 2     | 4                | about 50 |
| `delete`       | 1     | 2                | about 50 |
| `item add`     | 1     | 2                | about 50 |
| `item move`    | 4     | 6                | about 50 |
| `item remove`  | 2     | 3                | about 50 |

`create --dry-run` reads nothing. `delete`, `item add` and `item remove` make the same reads under `--dry-run` and no write. `update --dry-run` reads once (2 under `YT_TOKEN`) and `item move --dry-run` twice (3 under `YT_TOKEN`): both read again only when they write.
