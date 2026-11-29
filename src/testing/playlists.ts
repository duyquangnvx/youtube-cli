import type { z } from "zod";

import type { Privacy } from "../playlists.ts";
import type { GoogleAnswer } from "./google.ts";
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
