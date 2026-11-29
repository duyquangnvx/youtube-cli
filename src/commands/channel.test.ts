import { signIn } from "@duyquangnvx/agentcli/testkit";
import { afterEach, expect, test } from "vitest";

import { cli } from "../cli.ts";
import {
  approve,
  CHANNELS,
  channelList,
  googleError,
  startGoogle,
  TOKEN,
  tokenAnswer,
  type Google,
  type GoogleAnswer,
} from "../testing/google.ts";

const ALICE = { id: "UCalice000000000000000000", handle: "@alice" };

let google: Google | undefined;

afterEach(async () => {
  await google?.dispose();
  google = undefined;
});

const signedIn = async (...channelAnswers: readonly GoogleAnswer[]): Promise<Google> => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" })],
    [`GET ${CHANNELS}`]: [channelList(ALICE), ...channelAnswers],
  });
  google = fake;
  await signIn(cli, { ...fake.options(), redirect: approve });
  return fake;
};

test("channel get reports the signed-in Channel's title, handle and counts as numbers", async () => {
  const fake = await signedIn(
    channelList({
      ...ALICE,
      title: "Alice Reads",
      subscriberCount: 1200,
      videoCount: 42,
      viewCount: 98_765,
    }),
  );

  const { exitCode, data } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: ALICE.id,
    handle: "@alice",
    title: "Alice Reads",
    subscriberCount: 1200,
    videoCount: 42,
    viewCount: 98_765,
  });
  const call = fake.requests.at(-1);
  expect(Object.fromEntries(call?.url.searchParams ?? [])).toEqual({
    part: "snippet,statistics",
    mine: "true",
  });
});

test("channel get reports a hidden subscriber count as null", async () => {
  const fake = await signedIn(channelList(ALICE));

  const { data } = await cli.run(["channel", "get", "--account", ALICE.id], fake.options());

  expect(data).toMatchObject({ subscriberCount: null });
});

test("a refusal from YouTube fails YOUTUBE_REFUSED with Google's reason", async () => {
  const fake = await signedIn(
    googleError({ httpCode: 400, reason: "badRequest", message: "Bad Request." }),
  );

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(1);
  expect(error).toMatchObject({
    code: "YOUTUBE_REFUSED",
    details: { httpCode: 400, reason: "badRequest" },
  });
});

test("a grant that no longer maps to a Channel fails CHANNEL_NOT_FOUND pointing at a new login", async () => {
  const fake = await signedIn(channelList());

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("CHANNEL_NOT_FOUND");
  expect(error?.hint).toContain("yt auth login");
  expect(error?.hint).toContain("channel picker");
});

test("a body YouTube answers that yt cannot read fails YOUTUBE_INVALID naming the call", async () => {
  const fake = await signedIn({ body: { items: [{ id: 7 }] } });

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_INVALID");
  expect(error?.message).toContain("GET /channels");
});
