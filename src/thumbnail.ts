import { defineResource } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { Count } from "./numbers.ts";
import { youtube, youtubeErrors } from "./youtube.ts";

const MIB = 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 50 * MIB;

const SIGNATURES = [
  { type: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
] as const;

const SIGNATURE_BYTES = Math.max(...SIGNATURES.map(({ bytes }) => bytes.length));

export const Thumbnail = z.object({
  id: z.string().describe("The Video id"),
  url: z.string().describe("Where YouTube serves the largest size of the new thumbnail"),
  width: Count.describe("The largest size's width in pixels"),
  height: Count.describe("The largest size's height in pixels"),
});

export type Thumbnail = z.infer<typeof Thumbnail>;

const YoutubeThumbnail = z.object({ url: z.string(), width: Count, height: Count });

const ThumbnailSizes = z.record(z.string(), YoutubeThumbnail);

const ThumbnailSetAnswer = z.object({ items: z.tuple([ThumbnailSizes], ThumbnailSizes) });

export interface Thumbnails {
  readonly check: (file: File) => Promise<File>;
  readonly set: (videoId: string, file: File) => Promise<Thumbnail>;
}

export const thumbnails = defineResource({
  uses: { youtube },
  errors: {
    YOUTUBE_INVALID: youtubeErrors.YOUTUBE_INVALID,
    THUMBNAIL_INVALID: {
      exit: "usage",
      description:
        "The image is not one YouTube takes as a thumbnail: a JPEG or PNG file of at most 50 MB.",
    },
  },
  create: (ctx): Thumbnails => {
    const check = async (file: File): Promise<File> => {
      if (file.size > MAX_THUMBNAIL_BYTES) {
        throw ctx.fail(
          "THUMBNAIL_INVALID",
          `${file.name} holds ${file.size} bytes; YouTube takes a thumbnail of at most ${MAX_THUMBNAIL_BYTES} bytes (50 MB).`,
          { details: { size: file.size, maxSize: MAX_THUMBNAIL_BYTES } },
        );
      }
      const head = new Uint8Array(await file.slice(0, SIGNATURE_BYTES).arrayBuffer());
      const signature = SIGNATURES.find(({ bytes }) =>
        bytes.every((byte, index) => head[index] === byte),
      );
      if (signature === undefined) {
        throw ctx.fail(
          "THUMBNAIL_INVALID",
          `${file.name} is neither a JPEG nor a PNG image, the two kinds YouTube takes as a thumbnail.`,
          { hint: "Export the thumbnail as a .jpg or .png file and pass that." },
        );
      }
      return new File([file], file.name, { type: signature.type });
    };
    return {
      check,
      set: async (videoId, file) => {
        const image = await check(file);
        const answer = await ctx.youtube.upload({
          method: "POST",
          to: { kind: "start", request: { path: "/thumbnails/set", query: { videoId } } },
          headers: { "content-type": image.type },
          content: image,
          idempotent: true,
        });
        const {
          items: [sizes],
        } = await answer.read(ThumbnailSetAnswer);
        const [largest] = Object.values(sizes).toSorted((a, b) => b.width - a.width);
        if (largest === undefined) {
          throw ctx.fail(
            "YOUTUBE_INVALID",
            "POST /upload/thumbnails/set answered 200 with no thumbnail size.",
          );
        }
        return { id: videoId, ...largest };
      },
    };
  },
});
