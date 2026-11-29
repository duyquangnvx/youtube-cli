import type { GoogleAnswer } from "./google.ts";

export const PLAYLISTS = "https://www.googleapis.com/youtube/v3/playlists";
export const PLAYLIST_ITEMS = "https://www.googleapis.com/youtube/v3/playlistItems";

type Privacy = "public" | "unlisted" | "private";

export interface PlaylistFixture {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly privacy?: Privacy;
  readonly itemCount?: number;
  readonly defaultLanguage?: string;
}

const playlistResource = ({
  id,
  title = `Playlist ${id}`,
  description = "",
  privacy = "private",
  itemCount = 0,
  defaultLanguage,
}: PlaylistFixture) => ({
  kind: "youtube#playlist",
  etag: `etag-${id}`,
  id,
  snippet: {
    publishedAt: "2026-11-01T00:00:00Z",
    channelId: "UCalice000000000000000000",
    title,
    description,
    thumbnails: { default: { url: "https://i.ytimg.com/img/no_thumbnail.jpg" } },
    channelTitle: "Alice Reads",
    ...(defaultLanguage === undefined ? {} : { defaultLanguage }),
    localized: { title, description },
  },
  status: { privacyStatus: privacy },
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

export const playlistItemList = (
  items: readonly PlaylistItemFixture[],
  { nextPageToken }: Page = {},
): GoogleAnswer => ({
  body: {
    kind: "youtube#playlistItemListResponse",
    etag: "etag-items",
    ...(nextPageToken === undefined ? {} : { nextPageToken }),
    pageInfo: { totalResults: items.length, resultsPerPage: items.length },
    items: items.map(({ id, playlistId, position, videoId, title = `Video ${videoId}` }) => ({
      kind: "youtube#playlistItem",
      etag: `etag-${id}`,
      id,
      snippet: {
        publishedAt: "2026-11-02T00:00:00Z",
        channelId: "UCalice000000000000000000",
        title,
        description: "",
        channelTitle: "Alice Reads",
        playlistId,
        position,
        resourceId: { kind: "youtube#video", videoId },
        videoOwnerChannelTitle: "Alice Reads",
        videoOwnerChannelId: "UCalice000000000000000000",
      },
      contentDetails: { videoId, videoPublishedAt: "2026-11-02T00:00:00Z" },
    })),
  },
});

export const noContent: GoogleAnswer = { httpCode: 204, body: undefined };
