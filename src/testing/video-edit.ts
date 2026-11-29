import type { GoogleAnswer } from "./google.ts";
import { videoResource, type VideoFixture } from "./videos.ts";

export const THUMBNAILS_SET = "https://www.googleapis.com/upload/youtube/v3/thumbnails/set";

export const updatedVideo = (video: VideoFixture): GoogleAnswer => ({ body: videoResource(video) });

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
