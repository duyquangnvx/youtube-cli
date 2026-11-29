import { CliError, defineResource, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import { channels } from "./channel.ts";
import { Count } from "./numbers.ts";
import { youtube, type PageRequest, type YoutubePage } from "./youtube.ts";

export const Privacy = z.enum(["public", "unlisted", "private"]);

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
export type PlaylistItem = z.infer<typeof PlaylistItem>;

type PlaylistFields = Omit<Playlist, "id">;

export const PlaylistEdits = z.object({
  title: z.string().min(1).optional().describe("The new title"),
  description: z.string().optional().describe("The new description; an empty one clears it"),
  privacy: Privacy.optional().describe("The new privacy: public, unlisted or private"),
});
export type PlaylistEdits = z.infer<typeof PlaylistEdits>;

const PLAYLISTS = "/playlists";
const PLAYLIST_ITEMS = "/playlistItems";
const WRITABLE_PARTS = "snippet,status";
const READ_PARTS = "snippet,status,contentDetails";
const PAGE_SIZE = 50;
const VIDEO_KIND = "youtube#video";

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
  snippet: z
    .object({
      playlistId: z.string(),
      position: Count,
      title: z.string(),
      resourceId: z.object({ videoId: z.string() }).catchall(z.json()),
    })
    .catchall(z.json()),
});
type PlaylistItemResource = z.infer<typeof PlaylistItemResource>;

const Lookup = z.object({ items: z.array(CountedPlaylistResource).default([]) });
const ItemLookup = z.object({ items: z.array(PlaylistItemResource).default([]) });
const Refusal = z.object({ reason: z.string() });

interface MissingNames {
  readonly playlist?: string;
  readonly item?: string;
}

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
  PLAYLIST_ITEM_NOT_FOUND: {
    exit: "notFound",
    description:
      "YouTube knows no Playlist item with that id, or it was removed from its Playlist.",
  },
} satisfies ErrorCodes;

export interface Playlists {
  readonly list: (page: PageRequest) => Promise<YoutubePage<CountedPlaylist>>;
  readonly find: (id: string) => Promise<CountedPlaylist>;
  readonly items: (id: string, page: PageRequest) => Promise<YoutubePage<PlaylistItem>>;
  readonly create: (fields: PlaylistFields) => Promise<Playlist>;
  readonly replace: (id: string, edits: PlaylistEdits) => Promise<Playlist>;
  readonly remove: (id: string) => Promise<void>;
  readonly addItem: (
    playlistId: string,
    videoId: string,
    position?: number,
  ) => Promise<PlaylistItem>;
  readonly findItem: (id: string) => Promise<PlaylistItem>;
  readonly moveItem: (id: string, position: number) => Promise<PlaylistItem>;
  readonly removeItem: (id: string) => Promise<void>;
}

export const playlists = defineResource({
  uses: { youtube, auth, channels },
  errors: playlistErrors,
  create: (ctx): Playlists => {
    const myChannelId = async (): Promise<string> =>
      ctx.auth.account?.key ?? (await ctx.channels.mine()).id;

    const notFound = (id: string, cause?: CliError): CliError =>
      ctx.fail(
        "PLAYLIST_NOT_FOUND",
        `The Channel has no Playlist ${id}: YouTube knows none with that id, or it is another Channel's.`,
        {
          hint: "List the Channel's Playlists with yt playlist list --account <channel>.",
          ...(cause === undefined ? {} : { cause }),
        },
      );

    const orNotFound = async <T>(id: string, call: Promise<T>): Promise<T> => {
      try {
        return await call;
      } catch (error) {
        if (error instanceof CliError && error.code === "YOUTUBE_NOT_FOUND") {
          throw notFound(id, error);
        }
        throw error;
      }
    };

    const itemNotFound = (id: string, cause?: CliError): CliError =>
      ctx.fail(
        "PLAYLIST_ITEM_NOT_FOUND",
        `YouTube knows no Playlist item ${id}, or it was removed from its Playlist.`,
        {
          hint: "List the Playlist's items and their ids with yt playlist get <playlist>.",
          ...(cause === undefined ? {} : { cause }),
        },
      );

    const missing = async <T>(call: Promise<T>, names: MissingNames): Promise<T> => {
      try {
        return await call;
      } catch (error) {
        if (error instanceof CliError && error.code === "YOUTUBE_NOT_FOUND") {
          const reason = Refusal.safeParse(error.details).data?.reason;
          if (reason === "playlistNotFound" && names.playlist !== undefined) {
            throw notFound(names.playlist, error);
          }
          if (reason === "playlistItemNotFound" && names.item !== undefined) {
            throw itemNotFound(names.item, error);
          }
        }
        throw error;
      }
    };

    const owned = async (id: string): Promise<CountedPlaylistResource> => {
      const [{ items }, channelId] = await Promise.all([
        ctx.youtube.get({ path: PLAYLISTS, query: { part: READ_PARTS, id } }, Lookup),
        myChannelId(),
      ]);
      const playlist = items.find((item) => item.snippet.channelId === channelId);
      if (playlist === undefined) throw notFound(id);
      return playlist;
    };

    const ownedItem = async (id: string): Promise<PlaylistItemResource> => {
      const { items } = await missing(
        ctx.youtube.get({ path: PLAYLIST_ITEMS, query: { part: "snippet", id } }, ItemLookup),
        { item: id },
      );
      const [item] = items;
      if (item === undefined) throw itemNotFound(id);
      await owned(item.snippet.playlistId);
      return item;
    };

    return {
      list: async (page) => {
        const { items, cursor } = await ctx.youtube.list(
          { path: PLAYLISTS, query: { part: READ_PARTS, mine: "true" } },
          CountedPlaylistResource,
          page,
          { pageSize: PAGE_SIZE },
        );
        return { items: items.map(countedPlaylistOf), cursor };
      },
      find: async (id) => countedPlaylistOf(await owned(id)),
      items: async (id, page) => {
        await owned(id);
        const { items, cursor } = await orNotFound(
          id,
          ctx.youtube.list(
            { path: PLAYLIST_ITEMS, query: { part: "snippet", playlistId: id } },
            PlaylistItemResource,
            page,
            { pageSize: PAGE_SIZE },
          ),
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
          await orNotFound(
            id,
            ctx.youtube.put(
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
          ),
        );
      },
      remove: async (id) => {
        await orNotFound(id, ctx.youtube.delete({ path: PLAYLISTS, query: { id } }));
      },
      addItem: async (playlistId, videoId, position) =>
        playlistItemOf(
          await missing(
            ctx.youtube.post(
              { path: PLAYLIST_ITEMS, query: { part: "snippet" } },
              {
                snippet: {
                  playlistId,
                  resourceId: { kind: VIDEO_KIND, videoId },
                  ...(position === undefined ? {} : { position }),
                },
              },
              PlaylistItemResource,
            ),
            { playlist: playlistId },
          ),
        ),
      findItem: async (id) => playlistItemOf(await ownedItem(id)),
      moveItem: async (id, position) => {
        const { snippet } = await ownedItem(id);
        return playlistItemOf(
          await missing(
            ctx.youtube.put(
              { path: PLAYLIST_ITEMS, query: { part: "snippet" } },
              { id, snippet: { ...snippet, position } },
              PlaylistItemResource,
            ),
            { item: id, playlist: snippet.playlistId },
          ),
        );
      },
      removeItem: async (id) => {
        await missing(ctx.youtube.delete({ path: PLAYLIST_ITEMS, query: { id } }), { item: id });
      },
    };
  },
});
