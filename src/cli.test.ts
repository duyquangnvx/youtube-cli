import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";
import { z } from "zod";

import { cli } from "./cli.ts";
import { startGoogle } from "./testing/google.ts";

const packageJson = z.object({ version: z.string() });

test("--version reports the version in package.json", async () => {
  const { version } = packageJson.parse(
    JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")),
  );

  const { exitCode, data } = await cli.run(["--version"]);

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ version });
});

test("an unknown command fails as a usage error", async () => {
  const { exitCode, error } = await cli.run(["nope"]);

  expect(exitCode).toBe(2);
  expect(error).toMatchObject({ code: "UNKNOWN_COMMAND" });
});

test("--help through the fake Google's options describes yt and touches no network", async () => {
  const google = await startGoogle();
  try {
    const { exitCode, stdout } = await cli.run(["--help"], google.options());

    expect(exitCode).toBe(0);
    expect(stdout).toContain("Usage: yt <command> [flags]");
    expect(google.requests).toEqual([]);
  } finally {
    await google.dispose();
  }
});
