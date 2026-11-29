import { fileURLToPath } from "node:url";

import { createCli } from "@duyquangnvx/agentcli";
import { globalSetup } from "@duyquangnvx/agentcli/setup";

const { setup, update } = globalSetup();

export const cli = createCli({
  name: "yt",
  description: "Manage the user's YouTube Channels through the YouTube Data and Analytics APIs.",
  packageDir: fileURLToPath(new URL("..", import.meta.url)),
  commands: { setup, update },
});
