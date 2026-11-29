import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { counted, SECONDS_PER_HOUR, SECONDS_PER_MINUTE } from "../numbers.ts";
import { Video, VideoPrivacy, videos, VideoSummary } from "../video.ts";

const DEFAULT_LIMIT = 50;

const twoDigits = (n: number): string => String(n).padStart(2, "0");

const clockOf = (totalSeconds: number): string => {
  const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((totalSeconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  return hours > 0
    ? `${hours}:${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `${minutes}:${twoDigits(seconds)}`;
};

const whenOf = (video: Video | VideoSummary): string =>
  video.privacy === "scheduled"
    ? `scheduled for ${video.scheduledAt}`
    : `published ${video.publishedAt}`;

const list = defineCommand({
  description:
    "List a Channel's Videos, newest upload first, with id, title, privacy, publish or scheduled time, duration and views.",
  input: z.object({
    privacy: VideoPrivacy.optional().describe(
      "Keep only Videos of this privacy; scheduled keeps Scheduled Videos, private keeps the other private Videos. A page keeps the matches among the --limit uploads it read, so it can hold fewer than --limit Videos, or none, while next is set: follow next until it is gone",
    ),
  }),
  output: z.array(VideoSummary),
  list: { limit: DEFAULT_LIMIT },
  uses: { videos },
  examples: [
    { input: {} },
    { description: "Only Scheduled Videos", input: { privacy: "scheduled" } },
  ],
  run: async ({ privacy, limit, cursor }, ctx) => {
    const page = await ctx.videos.list({ limit, cursor }, { privacy });
    return page.cursor === null ? [...page.videos] : ctx.page([...page.videos], page.cursor);
  },
  render: (listed) =>
    listed
      .map((video) =>
        [
          video.id,
          video.privacy,
          clockOf(video.durationSeconds),
          counted(video.viewCount, "views"),
          whenOf(video),
          video.title,
        ].join("  "),
      )
      .join("\n"),
});

const get = defineCommand({
  description:
    "Show a Video's full metadata: title, description, tags, category, language, privacy, schedule, made-for-kids, statistics and processing status.",
  input: z.object({
    id: z
      .string()
      .regex(/^[\w-]+$/, "A Video id holds only letters, digits, - and _")
      .describe("The Video id, from yt video list"),
  }),
  output: Video,
  positionals: ["id"],
  uses: { videos },
  examples: [{ input: { id: "9t4duGG15pE" } }],
  run: async ({ id }, ctx) => {
    const video = await ctx.videos.find(id);
    if (video === undefined) {
      throw ctx.fail("YOUTUBE_NOT_FOUND", `YouTube has no Video with id ${id}.`, {
        details: { id },
        hint: "Check the id: the Video was deleted, or it is not this Channel's to see.",
        run: { command: list, input: {} },
      });
    }
    return video;
  },
  render: (video) =>
    [
      `${video.title} (${video.id})`,
      [
        video.privacy,
        whenOf(video),
        clockOf(video.durationSeconds),
        video.madeForKids ? "made for kids" : "not made for kids",
      ].join(" · "),
      [
        counted(video.viewCount, "views"),
        video.likeCount === null ? "likes hidden" : counted(video.likeCount, "likes"),
        video.commentCount === null ? "comments off" : counted(video.commentCount, "comments"),
      ].join(" · "),
      `category ${video.categoryId} · language ${video.language ?? "unset"} · audio ${video.audioLanguage ?? "unset"}`,
      `upload ${video.uploadStatus} · processing ${video.processingStatus ?? "unreported"}`,
      ...(video.tags.length === 0 ? [] : [`tags: ${video.tags.join(", ")}`]),
      ...(video.description === "" ? [] : ["", video.description]),
    ].join("\n"),
});

export const videoCommands = { list, get };
