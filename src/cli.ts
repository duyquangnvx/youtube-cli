import { fileURLToPath } from "node:url";

import { createCli } from "@duyquangnvx/agentcli";
import { globalSetup } from "@duyquangnvx/agentcli/setup";

import { authCommands } from "./commands/auth.ts";
import { channelCommands } from "./commands/channel.ts";
import { videoEditCommands } from "./commands/video-edit.ts";
import { commentCommands } from "./commands/comment.ts";
import { commentWriteCommands } from "./commands/comment-write.ts";
import { videoCommands } from "./commands/video.ts";
import { playlistItemCommands } from "./commands/playlist-item.ts";
import { playlistCommands } from "./commands/playlist.ts";
import { insightCommands } from "./commands/insight.ts";
import { videoUpload } from "./commands/video-upload.ts";

const { setup, update } = globalSetup();

export const cli = createCli({
  name: "yt",
  description: "Manage the user's YouTube Channels through the YouTube Data and Analytics APIs.",
  packageDir: fileURLToPath(new URL("..", import.meta.url)),
  commands: {
    auth: authCommands,
    channel: channelCommands,
    comment: { ...commentCommands, ...commentWriteCommands },
    playlist: { ...playlistCommands, item: playlistItemCommands },
    video: { ...videoCommands, ...videoEditCommands, upload: videoUpload },
    insight: insightCommands,
    setup,
    update,
  },
});
