import { CliError, defineResource, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import { channels } from "./channel.ts";
import { Count } from "./numbers.ts";
import { VideoId } from "./video.ts";
import { youtube, type PageRequest, type YoutubePage } from "./youtube.ts";

export const Privacy = z.enum(["public", "unlisted", "private"]);

export const PlaylistId = z.string().min(1).brand<"PlaylistId">();
export type PlaylistId = z.infer<typeof PlaylistId>;

export const PlaylistItemId = z.string().min(1).brand<"PlaylistItemId">();
export type PlaylistItemId = z.infer<typeof PlaylistItemId>;

export const Playlist = z.object({
  id: PlaylistId.describe("The Playlist id, PL…"),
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
  id: PlaylistItemId.describe(
    "The Playlist item id, which names this one position in the Playlist",
  ),
  playlistId: PlaylistId.describe("The Playlist that holds it"),
  position: Count.describe("Its place in the Playlist, counting from 0"),
  videoId: VideoId.describe("The Video it holds"),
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
const ITEM_PARTS = "snippet";
const PAGE_SIZE = 50;
const VIDEO_KIND = "youtube#video";
const NOT_SHOWN_YET =
  "One made moments ago may not show yet: re-run the same call in a few seconds.";

const PlaylistResource = z.object({
  id: PlaylistId,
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
  id: PlaylistItemId,
  snippet: z
    .object({
      playlistId: PlaylistId,
      position: Count,
      title: z.string(),
      resourceId: z.object({ videoId: VideoId }).catchall(z.json()),
    })
    .catchall(z.json()),
});
type PlaylistItemResource = z.infer<typeof PlaylistItemResource>;

const Lookup = z.object({ items: z.array(CountedPlaylistResource).default([]) });
const ItemLookup = z.object({ items: z.array(PlaylistItemResource).default([]) });
const GoogleReason = z.object({ reason: z.string() });

type Subject =
  | { readonly kind: "playlist"; readonly playlist: PlaylistId }
  | { readonly kind: "itemLookup"; readonly item: PlaylistItemId }
  | { readonly kind: "item"; readonly item: PlaylistItemId; readonly playlist: PlaylistId };

const withCause = (cause: CliError | undefined): { readonly cause?: CliError } =>
  cause === undefined ? {} : { cause };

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
  readonly find: (id: PlaylistId) => Promise<CountedPlaylist>;
  readonly items: (id: PlaylistId, page: PageRequest) => Promise<YoutubePage<PlaylistItem>>;
  readonly create: (fields: PlaylistFields) => Promise<Playlist>;
  readonly replace: (id: PlaylistId, edits: PlaylistEdits) => Promise<Playlist>;
  readonly remove: (id: PlaylistId) => Promise<void>;
  readonly addItem: (
    playlistId: PlaylistId,
    videoId: VideoId,
    position?: number,
  ) => Promise<PlaylistItem>;
  readonly findItem: (id: PlaylistItemId) => Promise<PlaylistItem>;
  readonly moveItem: (id: PlaylistItemId, position: number) => Promise<PlaylistItem>;
  readonly removeItem: (item: PlaylistItem) => Promise<void>;
}

export const playlists = defineResource({
  uses: { youtube, auth, channels },
  errors: playlistErrors,
  create: (ctx): Playlists => {
    const myChannelId = async (): Promise<string> =>
      ctx.auth.account?.key ?? (await ctx.channels.mine()).id;

    const notFound = (id: PlaylistId, cause?: CliError): CliError =>
      ctx.fail(
        "PLAYLIST_NOT_FOUND",
        `The Channel has no Playlist ${id}: YouTube knows none with that id, or it is another Channel's.`,
        {
          hint: `List the Channel's Playlists with yt playlist list --account <channel>. ${NOT_SHOWN_YET}`,
          ...withCause(cause),
        },
      );

    const elsewhere = (item: PlaylistItemId, cause: CliError): CliError =>
      ctx.fail(
        "PLAYLIST_NOT_FOUND",
        `Playlist item ${item} is in a Playlist that is not the Channel's own.`,
        {
          hint: "List the Channel's Playlists with yt playlist list --account <channel>, and take item ids from yt playlist get.",
          cause,
        },
      );

    const itemNotFound = (id: PlaylistItemId, cause?: CliError): CliError =>
      ctx.fail(
        "PLAYLIST_ITEM_NOT_FOUND",
        `YouTube knows no Playlist item ${id}, or it was removed from its Playlist.`,
        {
          hint: `List the Playlist's items and their ids with yt playlist get <playlist>. ${NOT_SHOWN_YET}`,
          ...withCause(cause),
        },
      );

    const translated = (subject: Subject, error: CliError): CliError => {
      const reason = GoogleReason.safeParse(error.details).data?.reason;
      if (reason === "playlistNotFound" && subject.kind !== "itemLookup") {
        return notFound(subject.playlist, error);
      }
      if (reason === "playlistItemNotFound" && subject.kind !== "playlist") {
        return itemNotFound(subject.item, error);
      }
      if (reason === "playlistItemsNotAccessible" && subject.kind === "itemLookup") {
        return elsewhere(subject.item, error);
      }
      return error;
    };

    const about = async <T>(subject: Subject, call: Promise<T>): Promise<T> => {
      try {
        return await call;
      } catch (error) {
        throw error instanceof CliError ? translated(subject, error) : error;
      }
    };

    const owned = async (id: PlaylistId): Promise<CountedPlaylistResource> => {
      const [{ items }, channelId] = await Promise.all([
        ctx.youtube.get({ path: PLAYLISTS, query: { part: READ_PARTS, id } }, Lookup),
        myChannelId(),
      ]);
      const playlist = items.find((item) => item.snippet.channelId === channelId);
      if (playlist === undefined) throw notFound(id);
      return playlist;
    };

    const ownedItem = async (id: PlaylistItemId): Promise<PlaylistItemResource> => {
      const { items } = await about(
        { kind: "itemLookup", item: id },
        ctx.youtube.get({ path: PLAYLIST_ITEMS, query: { part: ITEM_PARTS, id } }, ItemLookup),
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
        const { items, cursor } = await about(
          { kind: "playlist", playlist: id },
          ctx.youtube.list(
            { path: PLAYLIST_ITEMS, query: { part: ITEM_PARTS, playlistId: id } },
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
          await about(
            { kind: "playlist", playlist: id },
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
        await about(
          { kind: "playlist", playlist: id },
          ctx.youtube.delete({ path: PLAYLISTS, query: { id } }),
        );
      },
      addItem: async (playlistId, videoId, position) =>
        playlistItemOf(
          await about(
            { kind: "playlist", playlist: playlistId },
            ctx.youtube.post(
              { path: PLAYLIST_ITEMS, query: { part: ITEM_PARTS } },
              {
                snippet: {
                  playlistId,
                  resourceId: { kind: VIDEO_KIND, videoId },
                  ...(position === undefined ? {} : { position }),
                },
              },
              PlaylistItemResource,
            ),
          ),
        ),
      findItem: async (id) => playlistItemOf(await ownedItem(id)),
      moveItem: async (id, position) => {
        const { snippet } = await ownedItem(id);
        return playlistItemOf(
          await about(
            { kind: "item", item: id, playlist: snippet.playlistId },
            ctx.youtube.put(
              { path: PLAYLIST_ITEMS, query: { part: ITEM_PARTS } },
              { id, snippet: { ...snippet, position } },
              PlaylistItemResource,
            ),
          ),
        );
      },
      removeItem: async ({ id, playlistId }) => {
        await about(
          { kind: "item", item: id, playlist: playlistId },
          ctx.youtube.delete({ path: PLAYLIST_ITEMS, query: { id } }),
        );
      },
    };
  },
});
