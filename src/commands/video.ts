import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "../auth.ts";
import { clockOf, counted } from "../numbers.ts";
import { pageOut } from "../page.ts";
import { Video, VideoId, VideoPrivacy, videos, VideoSummary } from "../videos.ts";

const DEFAULT_LIMIT = 50;

const whenOf = (video: Video | VideoSummary): string =>
  video.privacy === "scheduled"
    ? `scheduled for ${video.scheduledAt}`
    : `published ${video.publishedAt}`;

export const list = defineCommand({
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
  run: async ({ privacy, limit, cursor }, ctx) =>
    pageOut(ctx, await ctx.videos.list({ limit, cursor }, { privacy })),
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

const audienceOf = (madeForKids: boolean | null): string => {
  if (madeForKids === null) return "made for kids not yet decided";
  return madeForKids ? "made for kids" : "not made for kids";
};

const get = defineCommand({
  description:
    "Show a Video's full metadata: title, description, tags, category, language, privacy, schedule, made-for-kids, statistics and processing status.",
  input: z.object({
    id: VideoId.describe("The Video id, from yt video list"),
  }),
  output: Video,
  positionals: ["id"],
  uses: { videos, auth },
  examples: [{ input: { id: "9t4duGG15pE" } }],
  run: ({ id }, ctx) =>
    ctx.videos.get(id, ctx.commandLine(list, { account: ctx.auth.account?.key })),
  render: (video) =>
    [
      `${video.title} (${video.id})`,
      [
        video.privacy,
        whenOf(video),
        clockOf(video.durationSeconds),
        audienceOf(video.madeForKids),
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
