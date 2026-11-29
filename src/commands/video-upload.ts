import { defineCommand } from "@duyquangnvx/agentcli";

import { playlists } from "../playlists.ts";
import { thumbnails } from "../thumbnail.ts";
import { upload, UploadedVideo, UploadInput } from "../upload.ts";
import { publishTime } from "../video.ts";

export const videoUpload = defineCommand({
  description:
    "Upload a video file as a new Video on the Channel, private unless --privacy says otherwise, or scheduled with --publish-at.",
  input: UploadInput,
  output: UploadedVideo,
  positionals: ["file"],
  effect: "write",
  uses: { upload, publishTime, thumbnails, playlists },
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
  plan: async ({ file: path, thumbnail, playlist, ...video }, ctx) => {
    ctx.publishTime.check(video.publishAt);
    const file = await ctx.openFile(path);
    if (file.size === 0) throw ctx.fail("VIDEO_FILE_EMPTY", `${path} holds no bytes.`);
    return {
      file,
      video,
      ...(thumbnail === undefined
        ? {}
        : {
            thumbnail: {
              path: thumbnail,
              image: await ctx.thumbnails.check(await ctx.openFile(thumbnail)),
            },
          }),
      ...(playlist === undefined ? {} : { playlist: await ctx.playlists.find(playlist) }),
    };
  },
  apply: ({ file, video, thumbnail, playlist }, ctx) =>
    ctx.upload.video(file, video, {
      ...(thumbnail === undefined ? {} : { thumbnail }),
      ...(playlist === undefined ? {} : { playlist: playlist.id }),
    }),
  render: (video) =>
    [
      `${video.title} (${video.privacy === "scheduled" ? `scheduled for ${video.scheduledAt}` : video.privacy})`,
      video.url,
      `upload status: ${video.uploadStatus}`,
      ...(video.thumbnail === undefined ? [] : [`thumbnail: ${video.thumbnail.url}`]),
      ...(video.playlistItem === undefined
        ? []
        : [
            `in Playlist ${video.playlistItem.playlistId} at position ${video.playlistItem.position}`,
          ]),
    ].join("\n"),
});
