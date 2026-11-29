import type { GoogleAnswer } from "./google.ts";
import { ALICE } from "./signed-in.ts";

export const PLAYLIST_ITEMS = "https://www.googleapis.com/youtube/v3/playlistItems";
export const VIDEOS = "https://www.googleapis.com/youtube/v3/videos";

export const UPLOADS = "UUalice000000000000000000";

export const uploadsList = (uploads: string = UPLOADS): GoogleAnswer => ({
  body: {
    kind: "youtube#channelListResponse",
    items: [
      {
        kind: "youtube#channel",
        id: ALICE.id,
        contentDetails: { relatedPlaylists: { likes: "", uploads } },
      },
    ],
  },
});

export interface VideoFixture {
  readonly id: string;
  readonly title?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
  readonly categoryId?: string;
  readonly defaultLanguage?: string;
  readonly defaultAudioLanguage?: string;
  readonly privacy?: "public" | "unlisted" | "private";
  readonly publishAt?: string;
  readonly publishedAt?: string;
  readonly duration?: string;
  readonly madeForKids?: boolean | "unset";
  readonly viewCount?: number;
  readonly likeCount?: number;
  readonly commentCount?: number;
  readonly uploadStatus?: string;
  readonly processingStatus?: string;
}

export const playlistItemsPage = (
  videos: readonly VideoFixture[],
  nextPageToken?: string,
): GoogleAnswer => ({
  body: {
    kind: "youtube#playlistItemListResponse",
    pageInfo: { totalResults: videos.length, resultsPerPage: videos.length },
    ...(nextPageToken === undefined ? {} : { nextPageToken }),
    items: videos.map(({ id, title = `Video ${id}` }) => ({
      kind: "youtube#playlistItem",
      id: `PLI-${id}`,
      snippet: { title, resourceId: { kind: "youtube#video", videoId: id } },
      contentDetails: { videoId: id },
    })),
  },
});

export const videoList = (...videos: readonly VideoFixture[]): GoogleAnswer => ({
  body: {
    kind: "youtube#videoListResponse",
    pageInfo: { totalResults: videos.length, resultsPerPage: videos.length },
    items: videos.map((video) => ({
      kind: "youtube#video",
      id: video.id,
      snippet: {
        publishedAt: video.publishedAt ?? "2026-11-01T08:00:00Z",
        channelId: ALICE.id,
        title: video.title ?? `Video ${video.id}`,
        description: video.description ?? "",
        ...(video.tags === undefined ? {} : { tags: video.tags }),
        categoryId: video.categoryId ?? "22",
        ...(video.defaultLanguage === undefined ? {} : { defaultLanguage: video.defaultLanguage }),
        ...(video.defaultAudioLanguage === undefined
          ? {}
          : { defaultAudioLanguage: video.defaultAudioLanguage }),
      },
      contentDetails: { duration: video.duration ?? "PT4M13S", definition: "hd" },
      status: {
        uploadStatus: video.uploadStatus ?? "processed",
        privacyStatus: video.privacy ?? "public",
        ...(video.publishAt === undefined ? {} : { publishAt: video.publishAt }),
        license: "youtube",
        embeddable: true,
        ...(video.madeForKids === "unset" ? {} : { madeForKids: video.madeForKids ?? false }),
      },
      statistics: {
        viewCount: String(video.viewCount ?? 0),
        ...(video.likeCount === undefined ? {} : { likeCount: String(video.likeCount) }),
        favoriteCount: "0",
        ...(video.commentCount === undefined ? {} : { commentCount: String(video.commentCount) }),
      },
      processingDetails: { processingStatus: video.processingStatus ?? "succeeded" },
    })),
  },
});
