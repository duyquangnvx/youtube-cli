import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import {
  CountedPlaylist,
  Playlist,
  PlaylistItem,
  playlists,
  Privacy,
  type PlaylistEdits,
} from "../playlists.ts";
import { pageOut } from "../youtube.ts";

const PAGE_LIMIT = 50;
const EXAMPLE_ID = "PLxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx";

const PlaylistId = z.string().min(1).describe("The Playlist id, PL…, from yt playlist list");

const list = defineCommand({
  description: "List the Channel's Playlists with id, title, description, privacy and item count.",
  input: z.object({}),
  output: z.array(CountedPlaylist),
  list: { limit: PAGE_LIMIT },
  uses: { playlists },
  run: async ({ limit, cursor }, ctx) => pageOut(ctx, await ctx.playlists.list({ limit, cursor })),
  render: (found) =>
    found
      .map(({ id, title, privacy, itemCount }) => `${id}  ${privacy}  ${itemCount} items  ${title}`)
      .join("\n"),
});

const get = defineCommand({
  description:
    "List a Playlist's Playlist items in order, each with its id, position and Video, to check a series' order.",
  input: z.object({ id: PlaylistId }),
  output: z.array(PlaylistItem),
  positionals: ["id"],
  list: { limit: PAGE_LIMIT },
  uses: { playlists },
  examples: [{ input: { id: EXAMPLE_ID } }],
  run: async ({ id, limit, cursor }, ctx) =>
    pageOut(ctx, await ctx.playlists.items(id, { limit, cursor })),
  render: (items) =>
    items
      .map(({ id, position, videoId, title }) => `${position}  ${videoId}  ${title}  (${id})`)
      .join("\n"),
});

const create = defineCommand({
  description: "Create a Playlist on the Channel with a title, description and privacy.",
  input: z.object({
    title: z.string().min(1).describe("The Playlist's title"),
    description: z.string().default("").describe("The Playlist's description"),
    privacy: Privacy.default("private").describe(
      "Who can see the Playlist: public, unlisted or private (the default)",
    ),
  }),
  output: Playlist,
  effect: "write",
  uses: { playlists },
  examples: [{ input: { title: "Book one", privacy: "unlisted" } }],
  plan: (fields) => ({ create: fields }),
  apply: ({ create: fields }, ctx) => ctx.playlists.create(fields),
});

const Edits = z.object({
  title: z.string().min(1).optional().describe("The new title"),
  description: z.string().optional().describe("The new description; an empty one clears it"),
  privacy: Privacy.optional().describe("The new privacy: public, unlisted or private"),
});

type Change<K extends keyof PlaylistEdits> = {
  readonly from: Playlist[K];
  readonly to: Playlist[K];
};
type Changes = { readonly [K in keyof PlaylistEdits]?: Change<K> };

const changesOf = (before: Playlist, edits: PlaylistEdits): Changes => ({
  ...(edits.title === undefined ? {} : { title: { from: before.title, to: edits.title } }),
  ...(edits.description === undefined
    ? {}
    : { description: { from: before.description, to: edits.description } }),
  ...(edits.privacy === undefined ? {} : { privacy: { from: before.privacy, to: edits.privacy } }),
});

const editsOf = ({ title, description, privacy }: Changes): PlaylistEdits => ({
  title: title?.to,
  description: description?.to,
  privacy: privacy?.to,
});

const update = defineCommand({
  description:
    "Change a Playlist's title, description or privacy, keeping every field not passed as it is.",
  input: Edits.extend({ id: PlaylistId }).refine(
    ({ title, description, privacy }) =>
      title !== undefined || description !== undefined || privacy !== undefined,
    { message: "Pass at least one of --title, --description or --privacy to change" },
  ),
  output: Playlist,
  positionals: ["id"],
  effect: "write",
  target: "id",
  uses: { playlists },
  examples: [{ input: { id: EXAMPLE_ID, title: "Book one, read aloud" } }],
  plan: async ({ id, ...edits }, ctx) => ({
    id,
    changes: changesOf(await ctx.playlists.find(id), edits),
  }),
  apply: ({ id, changes }, ctx) => ctx.playlists.replace(id, editsOf(changes)),
});

const remove = defineCommand({
  description:
    "Delete a Playlist from the Channel; its Videos stay. Needs --confirm with the Playlist id.",
  input: z.object({ id: PlaylistId }),
  output: CountedPlaylist,
  positionals: ["id"],
  effect: "destructive",
  target: "id",
  uses: { playlists },
  examples: [{ input: { id: EXAMPLE_ID } }],
  plan: async ({ id }, ctx) => ({ delete: await ctx.playlists.find(id) }),
  apply: async ({ delete: playlist }, ctx) => {
    await ctx.playlists.remove(playlist.id);
    return playlist;
  },
});

export const playlistCommands = { list, get, create, update, delete: remove };
