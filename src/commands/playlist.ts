import { defineCommand, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import {
  CountedPlaylist,
  CountedPlaylistResource,
  countedPlaylistOf,
  Playlist,
  PlaylistItem,
  PlaylistItemResource,
  playlistItemOf,
  playlistOf,
  PlaylistResource,
  Privacy,
} from "../playlists.ts";
import { youtube } from "../youtube.ts";

const PAGE_LIMIT = 50;
const PLAYLISTS = "/playlists";

const PlaylistId = z.string().min(1).describe("The Playlist id, PL…, from yt playlist list");

const playlistErrors = {
  PLAYLIST_NOT_FOUND: {
    exit: "notFound",
    description: "The Channel has no Playlist with that id; list them with yt playlist list.",
  },
} satisfies ErrorCodes;

const notFound = (id: string): string => `GET ${PLAYLISTS}?id=${id} answered no Playlist.`;
const NOT_FOUND_HINT = "Check the id with yt playlist list --account <channel>.";

const list = defineCommand({
  description: "List the Channel's Playlists with id, title, description, privacy and item count.",
  input: z.object({}),
  output: z.array(CountedPlaylist),
  list: { limit: PAGE_LIMIT },
  uses: { youtube },
  run: async ({ limit, cursor }, ctx) => {
    const page = await ctx.youtube.list(
      { path: PLAYLISTS, query: { part: "snippet,status,contentDetails", mine: "true" } },
      CountedPlaylistResource,
      { limit, cursor },
    );
    const playlists = page.items.map(countedPlaylistOf);
    return page.cursor === undefined ? playlists : ctx.page(playlists, page.cursor);
  },
  render: (playlists) =>
    playlists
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
  uses: { youtube },
  examples: [{ input: { id: "PLxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" } }],
  run: async ({ id, limit, cursor }, ctx) => {
    const page = await ctx.youtube.list(
      { path: "/playlistItems", query: { part: "snippet", playlistId: id } },
      PlaylistItemResource,
      { limit, cursor },
    );
    const items = page.items.map(playlistItemOf);
    return page.cursor === undefined ? items : ctx.page(items, page.cursor);
  },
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
  uses: { youtube },
  examples: [{ input: { title: "Book one", privacy: "unlisted" } }],
  plan: ({ title, description, privacy }) => ({ create: { title, description, privacy } }),
  apply: async ({ create: { title, description, privacy } }, ctx) =>
    playlistOf(
      await ctx.youtube.send(
        "POST",
        { path: PLAYLISTS, query: { part: "snippet,status" } },
        { snippet: { title, description }, status: { privacyStatus: privacy } },
        PlaylistResource,
      ),
    ),
});

const Edits = z.object({
  title: z.string().min(1).optional().describe("The new title"),
  description: z.string().optional().describe("The new description; an empty one clears it"),
  privacy: Privacy.optional().describe("The new privacy: public, unlisted or private"),
});
type Edits = z.infer<typeof Edits>;
type Edit<K extends keyof Edits> = { readonly from: Playlist[K]; readonly to: Playlist[K] };
type Changes = { readonly [K in keyof Edits]?: Edit<K> };

const changesOf = (before: Playlist, edits: Edits): Changes => ({
  ...(edits.title === undefined ? {} : { title: { from: before.title, to: edits.title } }),
  ...(edits.description === undefined
    ? {}
    : { description: { from: before.description, to: edits.description } }),
  ...(edits.privacy === undefined ? {} : { privacy: { from: before.privacy, to: edits.privacy } }),
});

const PlaylistLookup = z.object({ items: z.array(PlaylistResource).default([]) });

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
  uses: { youtube },
  errors: playlistErrors,
  examples: [
    { input: { id: "PLxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx", title: "Book one, read aloud" } },
  ],
  plan: async ({ id, ...edits }, ctx) => {
    const {
      items: [current],
    } = await ctx.youtube.get(
      { path: PLAYLISTS, query: { part: "snippet,status", id } },
      PlaylistLookup,
    );
    if (current === undefined)
      throw ctx.fail("PLAYLIST_NOT_FOUND", notFound(id), { hint: NOT_FOUND_HINT });
    const before = playlistOf(current);
    return {
      id,
      changes: changesOf(before, edits),
      send: {
        id,
        snippet: {
          ...current.snippet,
          title: edits.title ?? before.title,
          description: edits.description ?? before.description,
        },
        status: { ...current.status, privacyStatus: edits.privacy ?? before.privacy },
      },
    };
  },
  apply: async ({ send }, ctx) =>
    playlistOf(
      await ctx.youtube.send(
        "PUT",
        { path: PLAYLISTS, query: { part: "snippet,status" } },
        send,
        PlaylistResource,
      ),
    ),
});

const CountedPlaylistLookup = z.object({ items: z.array(CountedPlaylistResource).default([]) });

const remove = defineCommand({
  description:
    "Delete a Playlist from the Channel; its Videos stay. Needs --confirm with the Playlist id.",
  input: z.object({ id: PlaylistId }),
  output: CountedPlaylist,
  positionals: ["id"],
  effect: "destructive",
  target: "id",
  uses: { youtube },
  errors: playlistErrors,
  examples: [{ input: { id: "PLxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" } }],
  plan: async ({ id }, ctx) => {
    const {
      items: [current],
    } = await ctx.youtube.get(
      { path: PLAYLISTS, query: { part: "snippet,status,contentDetails", id } },
      CountedPlaylistLookup,
    );
    if (current === undefined)
      throw ctx.fail("PLAYLIST_NOT_FOUND", notFound(id), { hint: NOT_FOUND_HINT });
    return { delete: countedPlaylistOf(current) };
  },
  apply: async ({ delete: playlist }, ctx) => {
    await ctx.youtube.delete({ path: PLAYLISTS, query: { id: playlist.id } });
    return playlist;
  },
});

export const playlistCommands = { list, get, create, update, delete: remove };
