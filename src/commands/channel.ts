import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { Channel, channels } from "../channels.ts";
import { counted } from "../numbers.ts";

const get = defineCommand({
  description: "Show a Channel's title, handle, subscriber count, Video count and total views.",
  input: z.object({}),
  output: Channel,
  uses: { channels },
  run: (_input, ctx) => ctx.channels.mine(),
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
