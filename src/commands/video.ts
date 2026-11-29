import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { CHANNEL_PICKER_HINT } from "../google.ts";
import { Video, VIDEO_PARTS, VideoPrivacy, videoOf, YoutubeVideo } from "../video.ts";
import { youtube } from "../youtube.ts";
import { channelErrors } from "./channel.ts";

const PAGE_LIMIT = 50;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;

const Uploads = z.object({
  items: z
    .array(
      z.object({
        contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string() }) }),
      }),
    )
    .default([]),
});

const PlaylistItems = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(z.object({ contentDetails: z.object({ videoId: z.string() }) })),
});

const Videos = z.object({ items: z.array(YoutubeVideo).default([]) });

const VideoSummary = Video.pick({
  id: true,
  title: true,
  privacy: true,
  publishedAt: true,
  scheduledAt: true,
  durationSeconds: true,
  viewCount: true,
});

const twoDigits = (n: number): string => String(n).padStart(2, "0");

const clockOf = (totalSeconds: number): string => {
  const seconds = totalSeconds % SECONDS_PER_MINUTE;
  const minutes = Math.floor(totalSeconds / SECONDS_PER_MINUTE) % MINUTES_PER_HOUR;
  const hours = Math.floor(totalSeconds / (SECONDS_PER_MINUTE * MINUTES_PER_HOUR));
  return hours > 0
    ? `${hours}:${twoDigits(minutes)}:${twoDigits(seconds)}`
    : `${minutes}:${twoDigits(seconds)}`;
};

const whenOf = ({ publishedAt, scheduledAt }: Pick<Video, "publishedAt" | "scheduledAt">): string =>
  scheduledAt === null ? `published ${publishedAt ?? "never"}` : `scheduled for ${scheduledAt}`;

const list = defineCommand({
  description:
    "List a Channel's Videos, newest upload first, with id, title, privacy, publish or scheduled time, duration and views.",
  input: z.object({
    privacy: VideoPrivacy.optional().describe(
      "Keep only Videos of this privacy; scheduled keeps Scheduled Videos, private keeps the other private Videos",
    ),
  }),
  output: z.array(VideoSummary),
  list: { limit: PAGE_LIMIT },
  uses: { youtube },
  errors: channelErrors,
  examples: [
    { input: {} },
    { description: "Only Scheduled Videos", input: { privacy: "scheduled" } },
  ],
  run: async ({ privacy, limit, cursor }, ctx) => {
    const {
      items: [channel],
    } = await ctx.youtube.get(
      { path: "/channels", query: { part: "contentDetails", mine: "true" } },
      Uploads,
    );
    if (channel === undefined) {
      throw ctx.fail(
        "CHANNEL_NOT_FOUND",
        "GET /channels?mine=true answered no Channel for this sign-in.",
        {
          hint: `The Channel was deleted, or the sign-in no longer acts as one. ${CHANNEL_PICKER_HINT}`,
        },
      );
    }
    const playlistId = channel.contentDetails.relatedPlaylists.uploads;
    const found: Video[] = [];
    let read = 0;
    let pageToken = cursor;
    do {
      const page = await ctx.youtube.get(
        {
          path: "/playlistItems",
          query: {
            part: "contentDetails",
            playlistId,
            maxResults: String(Math.min(limit - read, PAGE_LIMIT)),
            ...(pageToken === undefined ? {} : { pageToken }),
          },
        },
        PlaylistItems,
      );
      read += page.items.length;
      pageToken = page.nextPageToken;
      const ids = page.items.map((item) => item.contentDetails.videoId);
      if (ids.length === 0) break;
      const { items } = await ctx.youtube.get(
        { path: "/videos", query: { part: VIDEO_PARTS, id: ids.join(",") } },
        Videos,
      );
      const byId = new Map(items.map((video) => [video.id, videoOf(video)]));
      found.push(...ids.flatMap((id) => byId.get(id) ?? []));
    } while (pageToken !== undefined && read < limit);
    const kept = found
      .filter((video) => privacy === undefined || video.privacy === privacy)
      .map((video) => VideoSummary.parse(video));
    return pageToken === undefined ? kept : ctx.page(kept, pageToken);
  },
  render: (videos) =>
    videos
      .map((video) =>
        [
          video.id,
          video.privacy,
          clockOf(video.durationSeconds),
          `${video.viewCount.toLocaleString("en-US")} views`,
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
  uses: { youtube },
  examples: [{ input: { id: "9t4duGG15pE" } }],
  run: async ({ id }, ctx) => {
    const {
      items: [video],
    } = await ctx.youtube.get({ path: "/videos", query: { part: VIDEO_PARTS, id } }, Videos);
    if (video === undefined) {
      throw ctx.fail("YOUTUBE_NOT_FOUND", `GET /videos answered no Video with id ${id}.`, {
        details: { id },
        hint: "Check the id: the Video was deleted, or it is not this Channel's to see.",
        run: { command: list, input: {} },
      });
    }
    return videoOf(video);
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
        `${video.viewCount.toLocaleString("en-US")} views`,
        video.likeCount === null
          ? "likes hidden"
          : `${video.likeCount.toLocaleString("en-US")} likes`,
        video.commentCount === null
          ? "comments off"
          : `${video.commentCount.toLocaleString("en-US")} comments`,
      ].join(" · "),
      `category ${video.categoryId} · language ${video.language ?? "unset"} · audio ${video.audioLanguage ?? "unset"}`,
      `upload ${video.uploadStatus} · processing ${video.processingStatus ?? "unreported"}`,
      ...(video.tags.length === 0 ? [] : [`tags: ${video.tags.join(", ")}`]),
      ...(video.description === "" ? [] : ["", video.description]),
    ].join("\n"),
});

export const videoCommands = { list, get };
