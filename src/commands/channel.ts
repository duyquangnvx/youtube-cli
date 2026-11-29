import { defineCommand, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { CHANNEL_PICKER_HINT } from "../google.ts";
import { youtube } from "../youtube.ts";

const Count = z.number().int().nonnegative();
const CountString = z.string().regex(/^\d+$/).transform(Number);

const MyChannel = z.object({
  items: z
    .array(
      z.object({
        id: z.string(),
        snippet: z.object({ title: z.string(), customUrl: z.string() }),
        statistics: z.object({
          subscriberCount: CountString.optional(),
          videoCount: CountString,
          viewCount: CountString,
        }),
      }),
    )
    .default([]),
});

const Channel = z.object({
  id: z.string().describe("The Channel id, UC…"),
  handle: z.string().describe("The Channel handle, with its @"),
  title: z.string().describe("The Channel's title"),
  subscriberCount: Count.nullable().describe(
    "Subscribers, rounded by YouTube; null when the Channel hides it",
  ),
  videoCount: Count.describe("Public Videos"),
  viewCount: Count.describe("Total views of the Channel's Videos"),
});

export const channelErrors = {
  CHANNEL_NOT_FOUND: {
    exit: "notFound",
    description: "YouTube knows no Channel for this sign-in; the hint is the login that picks one.",
  },
} satisfies ErrorCodes;

const counted = (count: number, noun: string): string => `${count.toLocaleString("en-US")} ${noun}`;

const get = defineCommand({
  description: "Show a Channel's title, handle, subscriber count, Video count and total views.",
  input: z.object({}),
  output: Channel,
  uses: { youtube },
  errors: channelErrors,
  run: async (_input, ctx) => {
    const {
      items: [channel],
    } = await ctx.youtube.get(
      { path: "/channels", query: { part: "snippet,statistics", mine: "true" } },
      MyChannel,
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
    return {
      id: channel.id,
      handle: channel.snippet.customUrl,
      title: channel.snippet.title,
      subscriberCount: channel.statistics.subscriberCount ?? null,
      videoCount: channel.statistics.videoCount,
      viewCount: channel.statistics.viewCount,
    };
  },
  render: (channel) =>
    [
      `${channel.title} (${channel.handle})`,
      channel.id,
      [
        channel.subscriberCount === null
          ? "subscribers hidden"
          : counted(channel.subscriberCount, "subscribers"),
        counted(channel.videoCount, "Videos"),
        counted(channel.viewCount, "views"),
      ].join(" · "),
    ].join("\n"),
});

export const channelCommands = { get };
