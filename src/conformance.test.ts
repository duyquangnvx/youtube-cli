import { fileURLToPath } from "node:url";

import { checkConformance } from "@duyquangnvx/agentcli/testkit";
import { expect, test } from "vitest";

const CONFORMANCE_TIMEOUT_MS = 120_000;
const bin = fileURLToPath(new URL("main.ts", import.meta.url));
const testkitNeedsPosixSignals = process.platform === "win32";
const needsNetwork = ["setup", "update"];

test.skipIf(testkitNeedsPosixSignals)(
  "yt keeps the agentcli Contract",
  { timeout: CONFORMANCE_TIMEOUT_MS },
  async () => {
    const { failures } = await checkConformance({
      command: [process.execPath, bin],
      skip: needsNetwork,
    });

    expect(failures).toEqual([]);
  },
);
