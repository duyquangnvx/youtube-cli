import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { Count } from "../numbers.ts";
import { PlaylistId, PlaylistItem, PlaylistItemId, playlists } from "../playlists.ts";
import { VideoId } from "../videos.ts";

const EXAMPLE_PLAYLIST = "PLxxxxxxxxxxx";
const EXAMPLE_ITEM = "UExxxxxxxxxxx";

const ItemIdFlag = PlaylistItemId.describe(
  "The Playlist item id from yt playlist get, not the Video id",
);

export const itemAdd = defineCommand({
  description:
    "Add a Video to a Playlist, at the end or at --position, and return the new Playlist item. A Video already in the Playlist is added again.",
  input: z.object({
    playlist: PlaylistId.describe("The Playlist id, PL…, from yt playlist list"),
    video: VideoId.describe("The Video id to add"),
    position: Count.optional().describe(
      "Where to put it, counting from 0; the Playlist's end when not given",
    ),
  }),
  output: PlaylistItem,
  positionals: ["playlist", "video"],
  effect: "write",
  target: "playlist",
  uses: { playlists },
  examples: [{ input: { playlist: EXAMPLE_PLAYLIST, video: "dQw4w9WgXcQ", position: 0 } }],
  plan: async ({ playlist, video, position }, ctx) => ({
    playlist: await ctx.playlists.find(playlist),
    videoId: video,
    position,
  }),
  apply: ({ playlist, videoId, position }, ctx) =>
    ctx.playlists.addItem(playlist.id, videoId, position),
});

const move = defineCommand({
  description: "Move a Playlist item to --position, counting from 0, and return it.",
  input: z.object({
    item: ItemIdFlag,
    position: Count.describe("Its new place in the Playlist, counting from 0"),
  }),
  output: PlaylistItem,
  positionals: ["item"],
  effect: "write",
  target: "item",
  uses: { playlists },
  examples: [{ input: { item: EXAMPLE_ITEM, position: 0 } }],
  plan: async ({ item, position }, ctx) => {
    const found = await ctx.playlists.findItem(item);
    return { item: found, position: { from: found.position, to: position } };
  },
  apply: ({ item, position }, ctx) => ctx.playlists.moveItem(item.id, position.to),
});

const remove = defineCommand({
  description:
    "Take a Playlist item out of its Playlist; the Video stays on the Channel. Needs --confirm with the Playlist item id.",
  input: z.object({ item: ItemIdFlag }),
  output: PlaylistItem,
  positionals: ["item"],
  effect: "destructive",
  target: "item",
  uses: { playlists },
  examples: [{ input: { item: EXAMPLE_ITEM } }],
  plan: async ({ item }, ctx) => ({ remove: await ctx.playlists.findItem(item) }),
  apply: async ({ remove: item }, ctx) => {
    await ctx.playlists.removeItem(item);
    return item;
  },
});

export const playlistItemCommands = { add: itemAdd, move, remove };
