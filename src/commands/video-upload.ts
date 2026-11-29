import { defineCommand } from "@duyquangnvx/agentcli";

import { upload, UploadedVideo, UploadInput } from "../upload.ts";
import { publishTime } from "../video.ts";

export const videoUpload = defineCommand({
  description:
    "Upload a video file as a new Video on the Channel, private unless --privacy says otherwise, or scheduled with --publish-at.",
  input: UploadInput,
  output: UploadedVideo,
  positionals: ["file"],
  effect: "write",
  uses: { upload, publishTime },
  errors: {
    VIDEO_FILE_EMPTY: { exit: "usage", description: "The file holds no bytes to upload." },
  },
  examples: [
    { input: { file: "chapter-1.mp4", title: "Chapter 1", madeForKids: false } },
    {
      description: "A Scheduled Video with its metadata",
      input: {
        file: "chapter-2.mp4",
        title: "Chapter 2",
        description: "The second chapter.",
        tags: ["audiobook"],
        category: "22",
        language: "vi",
        publishAt: "2026-12-01T19:00:00+07:00",
        madeForKids: false,
      },
    },
  ],
  plan: async ({ file: path, ...video }, ctx) => {
    ctx.publishTime.check(video.publishAt);
    const file = await ctx.openFile(path);
    if (file.size === 0) throw ctx.fail("VIDEO_FILE_EMPTY", `${path} holds no bytes.`);
    return { file, video };
  },
  apply: ({ file, video }, ctx) => ctx.upload.video(file, video),
  render: (video) =>
    [
      `${video.title} (${video.privacy === "scheduled" ? `scheduled for ${video.scheduledAt}` : video.privacy})`,
      video.url,
      `upload status: ${video.uploadStatus}`,
    ].join("\n"),
});
