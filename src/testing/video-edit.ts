import type { GoogleAnswer } from "./google.ts";
import { ALICE } from "./signed-in.ts";
import type { VideoFixture } from "./videos.ts";

export const THUMBNAILS_SET = "https://www.googleapis.com/upload/youtube/v3/thumbnails/set";

export const updatedVideo = (video: VideoFixture): GoogleAnswer => ({
  body: {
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
    },
    status: {
      uploadStatus: video.uploadStatus ?? "processed",
      privacyStatus: video.privacy ?? "public",
      ...(video.publishAt === undefined ? {} : { publishAt: video.publishAt }),
      license: "youtube",
      embeddable: true,
      madeForKids: video.madeForKids ?? false,
    },
  },
});

export const deleted: GoogleAnswer = { httpCode: 204 };

const THUMBNAIL_SIZES = [
  ["default", 120, 90],
  ["medium", 320, 180],
  ["high", 480, 360],
] as const;

export const thumbnailSet = (videoId: string): GoogleAnswer => ({
  body: {
    kind: "youtube#thumbnailSetResponse",
    items: [
      Object.fromEntries(
        THUMBNAIL_SIZES.map(([size, width, height]) => [
          size,
          { url: `https://i.ytimg.com/vi/${videoId}/${size}.jpg`, width, height },
        ]),
      ),
    ],
  },
});
