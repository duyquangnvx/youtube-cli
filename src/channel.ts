import { defineResource } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import { CHANNEL_PICKER_HINT } from "./google.ts";
import { Count, CountString } from "./numbers.ts";
import { youtube } from "./youtube.ts";

const YoutubeChannel = z.object({
  id: z.string(),
  snippet: z.object({ title: z.string(), customUrl: z.string() }),
  statistics: z.object({
    subscriberCount: CountString.optional(),
    videoCount: CountString,
    viewCount: CountString,
  }),
});

const YoutubeUploads = z.object({
  contentDetails: z.object({ relatedPlaylists: z.object({ uploads: z.string() }) }),
});

const ChannelId = z.string().min(1).brand<"ChannelId">();
type ChannelId = z.infer<typeof ChannelId>;

export const Channel = z.object({
  id: z.string().describe("The Channel id, UC…"),
  handle: z.string().describe("The Channel handle, with its @"),
  title: z.string().describe("The Channel's title"),
  subscriberCount: Count.nullable().describe(
    "Subscribers, rounded by YouTube; null when the Channel hides it",
  ),
  videoCount: Count.describe("Public Videos"),
  viewCount: Count.describe("Total views of the Channel's Videos"),
});

type Channel = z.infer<typeof Channel>;

export interface Channels {
  readonly mine: () => Promise<Channel>;
  readonly myId: () => Promise<ChannelId>;
  readonly uploadsPlaylistOfMine: () => Promise<string>;
}

export const channels = defineResource({
  uses: { youtube, auth },
  errors: {
    CHANNEL_NOT_FOUND: {
      exit: "notFound",
      description:
        "YouTube knows no Channel for this sign-in; the hint is the login that picks one.",
    },
  },
  create: (ctx): Channels => {
    const mine = async <T>(part: string, schema: z.ZodType<T>): Promise<T> => {
      const {
        items: [channel],
      } = await ctx.youtube.get(
        { path: "/channels", query: { part, mine: "true" } },
        z.object({ items: z.array(schema).default([]) }),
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
      return channel;
    };
    const myChannel = async (): Promise<Channel> => {
      const { id, snippet, statistics } = await mine("snippet,statistics", YoutubeChannel);
      return {
        id,
        handle: snippet.customUrl,
        title: snippet.title,
        subscriberCount: statistics.subscriberCount ?? null,
        videoCount: statistics.videoCount,
        viewCount: statistics.viewCount,
      };
    };
    return {
      mine: myChannel,
      myId: async () => ChannelId.parse(ctx.auth.account?.key ?? (await myChannel()).id),
      uploadsPlaylistOfMine: async () =>
        (await mine("contentDetails", YoutubeUploads)).contentDetails.relatedPlaylists.uploads,
    };
  },
});
