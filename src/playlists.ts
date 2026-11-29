import { defineResource, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import { youtube, type PageRequest, type Paged } from "./youtube.ts";

export const Privacy = z.enum(["public", "unlisted", "private"]);

const Count = z.number().int().nonnegative();

export const Playlist = z.object({
  id: z.string().describe("The Playlist id, PL…"),
  title: z.string().describe("The Playlist's title"),
  description: z.string().describe("The Playlist's description, empty when it has none"),
  privacy: Privacy.describe("Who can see the Playlist: public, unlisted or private"),
});
export type Playlist = z.infer<typeof Playlist>;

export const CountedPlaylist = Playlist.extend({
  itemCount: Count.describe("How many Playlist items the Playlist holds"),
});
type CountedPlaylist = z.infer<typeof CountedPlaylist>;

export const PlaylistItem = z.object({
  id: z.string().describe("The Playlist item id, which names this one position in the Playlist"),
  playlistId: z.string().describe("The Playlist that holds it"),
  position: Count.describe("Its place in the Playlist, counting from 0"),
  videoId: z.string().describe("The Video it holds"),
  title: z.string().describe("The Video's title as YouTube lists it in the Playlist"),
});
type PlaylistItem = z.infer<typeof PlaylistItem>;

type PlaylistFields = Omit<Playlist, "id">;
export type PlaylistEdits = {
  readonly [K in keyof PlaylistFields]?: PlaylistFields[K] | undefined;
};

const PLAYLISTS = "/playlists";
const PLAYLIST_ITEMS = "/playlistItems";
const WRITABLE_PARTS = "snippet,status";
const READ_PARTS = "snippet,status,contentDetails";

const PlaylistResource = z.object({
  id: z.string(),
  snippet: z
    .object({ channelId: z.string(), title: z.string(), description: z.string().default("") })
    .catchall(z.json()),
  status: z.object({ privacyStatus: Privacy }).catchall(z.json()),
});
type PlaylistResource = z.infer<typeof PlaylistResource>;

const CountedPlaylistResource = PlaylistResource.extend({
  contentDetails: z.object({ itemCount: Count }),
});
type CountedPlaylistResource = z.infer<typeof CountedPlaylistResource>;

const PlaylistItemResource = z.object({
  id: z.string(),
  snippet: z.object({
    playlistId: z.string(),
    position: Count,
    title: z.string(),
    resourceId: z.object({ videoId: z.string() }),
  }),
});
type PlaylistItemResource = z.infer<typeof PlaylistItemResource>;

const Lookup = z.object({ items: z.array(CountedPlaylistResource).default([]) });
const MyChannel = z.object({ items: z.array(z.object({ id: z.string() })).default([]) });

const playlistOf = ({ id, snippet, status }: PlaylistResource): Playlist => ({
  id,
  title: snippet.title,
  description: snippet.description,
  privacy: status.privacyStatus,
});

const countedPlaylistOf = (resource: CountedPlaylistResource): CountedPlaylist => ({
  ...playlistOf(resource),
  itemCount: resource.contentDetails.itemCount,
});

const playlistItemOf = ({ id, snippet }: PlaylistItemResource): PlaylistItem => ({
  id,
  playlistId: snippet.playlistId,
  position: snippet.position,
  videoId: snippet.resourceId.videoId,
  title: snippet.title,
});

const playlistErrors = {
  PLAYLIST_NOT_FOUND: {
    exit: "notFound",
    description:
      "The Channel has no Playlist with that id: YouTube knows none, or it is another Channel's.",
  },
} satisfies ErrorCodes;

export interface Playlists {
  readonly list: (page: PageRequest) => Promise<Paged<CountedPlaylist>>;
  readonly find: (id: string) => Promise<CountedPlaylist>;
  readonly items: (id: string, page: PageRequest) => Promise<Paged<PlaylistItem>>;
  readonly create: (fields: PlaylistFields) => Promise<Playlist>;
  readonly replace: (id: string, edits: PlaylistEdits) => Promise<Playlist>;
  readonly remove: (id: string) => Promise<void>;
}

export const playlists = defineResource({
  uses: { youtube, auth },
  errors: playlistErrors,
  create: (ctx): Playlists => {
    const myChannelId = async (): Promise<string | undefined> => {
      const signedIn = ctx.auth.account?.key;
      if (signedIn !== undefined) return signedIn;
      const {
        items: [channel],
      } = await ctx.youtube.get(
        { path: "/channels", query: { part: "id", mine: "true" } },
        MyChannel,
      );
      return channel?.id;
    };

    const owned = async (id: string): Promise<CountedPlaylistResource> => {
      const [{ items }, channelId] = await Promise.all([
        ctx.youtube.get({ path: PLAYLISTS, query: { part: READ_PARTS, id } }, Lookup),
        myChannelId(),
      ]);
      const playlist = items.find((item) => item.snippet.channelId === channelId);
      if (playlist === undefined) {
        throw ctx.fail(
          "PLAYLIST_NOT_FOUND",
          `The Channel has no Playlist ${id}: YouTube knows none with that id, or it is another Channel's.`,
          { hint: "List the Channel's Playlists with yt playlist list --account <channel>." },
        );
      }
      return playlist;
    };

    return {
      list: async (page) => {
        const { items, cursor } = await ctx.youtube.list(
          { path: PLAYLISTS, query: { part: READ_PARTS, mine: "true" } },
          CountedPlaylistResource,
          page,
        );
        return { items: items.map(countedPlaylistOf), cursor };
      },
      find: async (id) => countedPlaylistOf(await owned(id)),
      items: async (id, page) => {
        await owned(id);
        const { items, cursor } = await ctx.youtube.list(
          { path: PLAYLIST_ITEMS, query: { part: "snippet", playlistId: id } },
          PlaylistItemResource,
          page,
        );
        return { items: items.map(playlistItemOf), cursor };
      },
      create: async ({ title, description, privacy }) =>
        playlistOf(
          await ctx.youtube.post(
            { path: PLAYLISTS, query: { part: WRITABLE_PARTS } },
            { snippet: { title, description }, status: { privacyStatus: privacy } },
            PlaylistResource,
          ),
        ),
      replace: async (id, { title, description, privacy }) => {
        const { snippet, status } = await owned(id);
        return playlistOf(
          await ctx.youtube.put(
            { path: PLAYLISTS, query: { part: WRITABLE_PARTS } },
            {
              id,
              snippet: {
                ...snippet,
                title: title ?? snippet.title,
                description: description ?? snippet.description,
              },
              status: { ...status, privacyStatus: privacy ?? status.privacyStatus },
            },
            PlaylistResource,
          ),
        );
      },
      remove: async (id) => {
        await ctx.youtube.delete({ path: PLAYLISTS, query: { id } });
      },
    };
  },
});
