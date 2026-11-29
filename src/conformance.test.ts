import { fileURLToPath } from "node:url";

import { checkConformance } from "@duyquangnvx/agentcli/testkit";
import { expect, test } from "vitest";

const CONFORMANCE_TIMEOUT_MS = 120_000;
const bin = fileURLToPath(new URL("main.ts", import.meta.url));
const testkitNeedsPosixSignals = process.platform === "win32";
const needsNetworkOrSignIn = [
  "setup",
  "update",
  "auth logout",
  "channel get",
  "video list",
  "video get",
  "playlist list",
  "playlist get",
  "playlist create",
  "playlist update",
  "playlist delete",
  "playlist item add",
  "playlist item move",
  "playlist item remove",
  "insight channel",
  "insight video",
  "insight top",
  "video update",
  "video thumbnail set",
  "video delete",
  "comment list",
  "comment replies",
  "comment reply",
  "comment moderate",
  "comment delete",
];
const oauthClient = { YT_CLIENT_ID: "conformance-client", YT_CLIENT_SECRET: "conformance-secret" };

test.skipIf(testkitNeedsPosixSignals)(
  "yt keeps the agentcli Contract",
  { timeout: CONFORMANCE_TIMEOUT_MS },
  async () => {
    const { failures } = await checkConformance({
      command: [process.execPath, bin],
      env: oauthClient,
      skip: needsNetworkOrSignIn,
    });

    expect(failures).toEqual([]);
  },
);
