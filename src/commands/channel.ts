import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { youtube } from "../youtube.ts";

const Count = z.number().int().nonnegative();
const CountString = z.string().regex(/^\d+$/).transform(Number);

const MyChannel = z.object({
  items: z.tuple([
    z.object({
      id: z.string(),
      snippet: z.object({ title: z.string(), customUrl: z.string() }),
      statistics: z.object({
        subscriberCount: CountString.optional(),
        videoCount: CountString,
        viewCount: CountString,
      }),
    }),
  ]),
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

const get = defineCommand({
  description: "Show a Channel's title, handle, subscriber count, Video count and total views.",
  input: z.object({}),
  output: Channel,
  uses: { youtube },
  run: async (_input, ctx) => {
    const {
      items: [channel],
    } = await ctx.youtube.get(
      { path: "/channels", query: { part: "snippet,statistics", mine: "true" } },
      MyChannel,
    );
    return {
      id: channel.id,
      handle: channel.snippet.customUrl,
      title: channel.snippet.title,
      subscriberCount: channel.statistics.subscriberCount ?? null,
      videoCount: channel.statistics.videoCount,
      viewCount: channel.statistics.viewCount,
    };
  },
});

export const channelCommands = { get };
