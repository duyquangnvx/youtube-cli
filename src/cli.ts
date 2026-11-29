import { fileURLToPath } from "node:url";

import { createCli } from "@duyquangnvx/agentcli";
import { globalSetup } from "@duyquangnvx/agentcli/setup";

import { authCommands } from "./commands/auth.ts";
import { channelCommands } from "./commands/channel.ts";
import { videoCommands } from "./commands/video.ts";
import { playlistCommands } from "./commands/playlist.ts";
import { insightCommands } from "./commands/insight.ts";

const { setup, update } = globalSetup();

export const cli = createCli({
  name: "yt",
  description: "Manage the user's YouTube Channels through the YouTube Data and Analytics APIs.",
  packageDir: fileURLToPath(new URL("..", import.meta.url)),
  commands: {
    auth: authCommands,
    channel: channelCommands,
    playlist: playlistCommands,
    video: videoCommands,
    insight: insightCommands,
    setup,
    update,
  },
});
