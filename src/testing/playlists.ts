import { z } from "zod";

import type { Privacy } from "../playlists.ts";
import { googleError, type GoogleAnswer, type GoogleAnswers } from "./google.ts";
import { bodyOf } from "./requests.ts";
import { ALICE } from "./signed-in.ts";

export const PLAYLISTS = "https://www.googleapis.com/youtube/v3/playlists";
export const PLAYLIST_ITEMS = "https://www.googleapis.com/youtube/v3/playlistItems";

export interface PlaylistFixture {
  readonly id: string;
  readonly channelId?: string;
  readonly title?: string;
  readonly description?: string;
  readonly privacy?: z.infer<typeof Privacy>;
  readonly itemCount?: number;
  readonly defaultLanguage?: string;
  readonly tags?: readonly string[];
  readonly podcastStatus?: "enabled" | "disabled";
}

interface PlaylistBody {
  readonly kind: "youtube#playlist";
  readonly etag: string;
  readonly id: string;
  readonly snippet: {
    readonly publishedAt: string;
    readonly channelId: string;
    readonly title: string;
    readonly description: string;
    readonly thumbnails: { readonly default: { readonly url: string } };
    readonly channelTitle: string;
    readonly defaultLanguage?: string;
    readonly tags?: readonly string[];
    readonly localized: { readonly title: string; readonly description: string };
  };
  readonly status: {
    readonly privacyStatus: z.infer<typeof Privacy>;
    readonly podcastStatus?: "enabled" | "disabled";
  };
  readonly contentDetails: { readonly itemCount: number };
}

const playlistResource = ({
  id,
  channelId = ALICE.id,
  title = `Playlist ${id}`,
  description = "",
  privacy = "private",
  itemCount = 0,
  defaultLanguage,
  tags,
  podcastStatus,
}: PlaylistFixture): PlaylistBody => ({
  kind: "youtube#playlist",
  etag: `etag-${id}`,
  id,
  snippet: {
    publishedAt: "2026-11-01T00:00:00Z",
    channelId,
    title,
    description,
    thumbnails: { default: { url: "https://i.ytimg.com/img/no_thumbnail.jpg" } },
    channelTitle: "Alice Reads",
    ...(defaultLanguage === undefined ? {} : { defaultLanguage }),
    ...(tags === undefined ? {} : { tags }),
    localized: { title, description },
  },
  status: {
    privacyStatus: privacy,
    ...(podcastStatus === undefined ? {} : { podcastStatus }),
  },
  contentDetails: { itemCount },
});

interface Page {
  readonly nextPageToken?: string;
}

export const playlistList = (
  playlists: readonly PlaylistFixture[],
  { nextPageToken }: Page = {},
): GoogleAnswer => ({
  body: {
    kind: "youtube#playlistListResponse",
    etag: "etag-list",
    ...(nextPageToken === undefined ? {} : { nextPageToken }),
    pageInfo: { totalResults: playlists.length, resultsPerPage: playlists.length },
    items: playlists.map(playlistResource),
  },
});

export const playlistAnswer = (playlist: PlaylistFixture): GoogleAnswer => ({
  body: playlistResource(playlist),
});

export interface PlaylistItemFixture {
  readonly id: string;
  readonly playlistId: string;
  readonly position: number;
  readonly videoId: string;
  readonly title?: string;
}

interface PlaylistItemBody {
  readonly kind: "youtube#playlistItem";
  readonly etag: string;
  readonly id: string;
  readonly snippet: {
    readonly publishedAt: string;
    readonly channelId: string;
    readonly title: string;
    readonly description: string;
    readonly thumbnails: { readonly default: { readonly url: string } };
    readonly channelTitle: string;
    readonly playlistId: string;
    readonly position: number;
    readonly resourceId: { readonly kind: "youtube#video"; readonly videoId: string };
    readonly videoOwnerChannelTitle: string;
    readonly videoOwnerChannelId: string;
  };
  readonly contentDetails: { readonly videoId: string; readonly videoPublishedAt: string };
}

const playlistItemResource = ({
  id,
  playlistId,
  position,
  videoId,
  title = `Video ${videoId}`,
}: PlaylistItemFixture): PlaylistItemBody => ({
  kind: "youtube#playlistItem",
  etag: `etag-${id}`,
  id,
  snippet: {
    publishedAt: "2026-11-02T00:00:00Z",
    channelId: ALICE.id,
    title,
    description: "",
    thumbnails: { default: { url: `https://i.ytimg.com/vi/${videoId}/default.jpg` } },
    channelTitle: "Alice Reads",
    playlistId,
    position,
    resourceId: { kind: "youtube#video", videoId },
    videoOwnerChannelTitle: "Alice Reads",
    videoOwnerChannelId: ALICE.id,
  },
  contentDetails: { videoId, videoPublishedAt: "2026-11-02T00:00:00Z" },
});

export const playlistItemList = (
  items: readonly PlaylistItemFixture[],
  { nextPageToken }: Page = {},
): GoogleAnswer => ({
  body: {
    kind: "youtube#playlistItemListResponse",
    etag: "etag-items",
    ...(nextPageToken === undefined ? {} : { nextPageToken }),
    pageInfo: { totalResults: items.length, resultsPerPage: items.length },
    items: items.map(playlistItemResource),
  },
});

export const playlistItemAnswer = (item: PlaylistItemFixture): GoogleAnswer => ({
  body: playlistItemResource(item),
});

export const noContent: GoogleAnswer = { httpCode: 204, body: undefined };

const InsertBody = z.object({
  snippet: z.object({
    playlistId: z.string(),
    resourceId: z.object({ videoId: z.string() }),
    position: z.number().int().optional(),
  }),
});

const UpdateBody = z.object({
  id: z.string(),
  snippet: z.object({ position: z.number().int() }),
});

const itemGone = googleError({
  httpCode: 404,
  reason: "playlistItemNotFound",
  message: "Playlist item not found.",
});

export interface PlaylistItemStore {
  readonly routes: GoogleAnswers;
  readonly items: () => readonly PlaylistItemFixture[];
}

const placed = (
  items: readonly PlaylistItemFixture[],
  item: Omit<PlaylistItemFixture, "position">,
  position: number | undefined,
): PlaylistItemFixture[] => {
  const others = items.filter(({ id }) => id !== item.id);
  const siblings = others
    .filter(({ playlistId }) => playlistId === item.playlistId)
    .toSorted((a, b) => a.position - b.position);
  const at = Math.min(position ?? siblings.length, siblings.length);
  const ordered = [...siblings.slice(0, at), item, ...siblings.slice(at)];
  return [
    ...others.filter(({ playlistId }) => playlistId !== item.playlistId),
    ...ordered.map((sibling, index) => ({ ...sibling, position: index })),
  ];
};

const without = (items: readonly PlaylistItemFixture[], id: string): PlaylistItemFixture[] => {
  const gone = items.find((item) => item.id === id);
  return items
    .filter((item) => item.id !== id)
    .map((item) =>
      gone !== undefined && item.playlistId === gone.playlistId && item.position > gone.position
        ? { ...item, position: item.position - 1 }
        : item,
    );
};

export const playlistItemStore = (
  initial: readonly PlaylistItemFixture[] = [],
): PlaylistItemStore => {
  let items: readonly PlaylistItemFixture[] = initial;
  let inserted = 0;

  const ordered = (): PlaylistItemFixture[] => items.toSorted((a, b) => a.position - b.position);

  return {
    items: ordered,
    routes: {
      [`GET ${PLAYLIST_ITEMS}`]: ({ url }) => {
        const id = url.searchParams.get("id");
        const playlistId = url.searchParams.get("playlistId");
        return playlistItemList(
          ordered().filter((item) =>
            id === null ? item.playlistId === playlistId : item.id === id,
          ),
        );
      },
      [`POST ${PLAYLIST_ITEMS}`]: (request) => {
        const { snippet } = InsertBody.parse(bodyOf(request));
        inserted += 1;
        const id = `PInew${inserted}`;
        items = placed(
          items,
          { id, playlistId: snippet.playlistId, videoId: snippet.resourceId.videoId },
          snippet.position,
        );
        const item = items.find((stored) => stored.id === id);
        return item === undefined ? itemGone : playlistItemAnswer(item);
      },
      [`PUT ${PLAYLIST_ITEMS}`]: (request) => {
        const { id, snippet } = UpdateBody.parse(bodyOf(request));
        const before = items.find((stored) => stored.id === id);
        if (before === undefined) return itemGone;
        items = placed(items, before, snippet.position);
        const after = items.find((stored) => stored.id === id);
        return after === undefined ? itemGone : playlistItemAnswer(after);
      },
      [`DELETE ${PLAYLIST_ITEMS}`]: ({ url }) => {
        const id = url.searchParams.get("id") ?? "";
        if (!items.some((stored) => stored.id === id)) return itemGone;
        items = without(items, id);
        return noContent;
      },
    },
  };
};
