import { expect, test } from "vitest";

import { cli } from "../cli.ts";
import { channelList } from "../testing/google.ts";
import { ALICE, BOB, signedIn } from "../testing/signed-in.ts";

test("channel get reports the signed-in Channel's title, handle and counts as numbers", async () => {
  const fake = await signedIn(cli, [ALICE], {
    channels: [
      channelList({
        ...ALICE,
        title: "Alice Reads",
        subscriberCount: 1200,
        videoCount: 42,
        viewCount: 98_765,
      }),
    ],
  });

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
  const fake = await signedIn(cli, [ALICE], { channels: [channelList(ALICE)] });

  const { data } = await cli.run(["channel", "get", "--account", ALICE.id], fake.options());

  expect(data).toMatchObject({ subscriberCount: null });
});

test("a grant that no longer maps to a Channel fails CHANNEL_NOT_FOUND pointing at a new login", async () => {
  const fake = await signedIn(cli, [ALICE], { channels: [channelList()] });

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("CHANNEL_NOT_FOUND");
  expect(error?.hint).toContain("yt auth login");
  expect(error?.hint).toContain("channel picker");
});

test("a body YouTube answers that yt cannot read fails YOUTUBE_INVALID naming the call", async () => {
  const fake = await signedIn(cli, [ALICE], { channels: [{ body: { items: [{ id: 7 }] } }] });

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_INVALID");
  expect(error?.message).toContain("GET /channels");
});

test("with one Channel signed in, a read without --account acts as it", async () => {
  const fake = await signedIn(cli, [ALICE], { channels: [channelList(ALICE)] });

  const { exitCode, data } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: ALICE.id, handle: ALICE.handle });
  expect(fake.requests.at(-1)?.authorization).toBe(`Bearer ${fake.accessTokenOf(ALICE)}`);
});

test("with two Channels signed in, --account names one by its id", async () => {
  const fake = await signedIn(cli, [ALICE, BOB], { channels: [channelList(BOB)] });

  const { exitCode, data } = await cli.run(["channel", "get", "--account", BOB.id], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: BOB.id, handle: BOB.handle });
  expect(fake.requests.at(-1)?.authorization).toBe(`Bearer ${fake.accessTokenOf(BOB)}`);
});

test("with two Channels signed in, --account names one by its handle", async () => {
  const fake = await signedIn(cli, [ALICE, BOB], { channels: [channelList(BOB)] });

  const { exitCode, data } = await cli.run(
    ["channel", "get", "--account", BOB.handle],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: BOB.id });
  expect(fake.requests.at(-1)?.authorization).toBe(`Bearer ${fake.accessTokenOf(BOB)}`);
});

test("with two Channels signed in, a read without --account fails ACCOUNT_REQUIRED listing both", async () => {
  const fake = await signedIn(cli, [ALICE, BOB]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("ACCOUNT_REQUIRED");
  expect(error?.message).toContain(`${ALICE.id} (${ALICE.handle})`);
  expect(error?.message).toContain(`${BOB.id} (${BOB.handle})`);
  expect(fake.requests).toHaveLength(sent);
});

test("a --account naming no signed-in Channel fails ACCOUNT_NOT_FOUND listing the signed-in Channels by handle and id", async () => {
  const fake = await signedIn(cli, [ALICE, BOB]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["channel", "get", "--account", "@carol"],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("ACCOUNT_NOT_FOUND");
  expect(error?.message).toContain("@carol");
  expect(error?.message).toContain(`${ALICE.id} (${ALICE.handle})`);
  expect(error?.message).toContain(`${BOB.id} (${BOB.handle})`);
  expect(error?.details).toMatchObject({
    accounts: [
      { key: ALICE.id, label: ALICE.handle },
      { key: BOB.id, label: BOB.handle },
    ],
  });
  expect(fake.requests).toHaveLength(sent);
});

test("a handle typed in another case names the signed-in Channel", async () => {
  const fake = await signedIn(cli, [ALICE, BOB], { channels: [channelList(ALICE)] });

  const { exitCode, data } = await cli.run(
    ["channel", "get", "--account", "@Alice"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: ALICE.id, handle: ALICE.handle });
  expect(fake.requests.at(-1)?.authorization).toBe(`Bearer ${fake.accessTokenOf(ALICE)}`);
});

test("on a terminal channel get prints readable text, not JSON", async () => {
  const fake = await signedIn(cli, [ALICE], {
    channels: [
      channelList({
        ...ALICE,
        title: "Alice Reads",
        subscriberCount: 1200,
        videoCount: 42,
        viewCount: 98_765,
      }),
    ],
  });

  const { exitCode, stdout } = await cli.run(["channel", "get"], {
    ...fake.options(),
    isTTY: true,
  });

  expect(exitCode).toBe(0);
  expect(stdout.trimEnd()).toBe(
    `Alice Reads (@alice)\n${ALICE.id}\n1,200 subscribers · 42 Videos · 98,765 views`,
  );
});

test("on a terminal a hidden subscriber count reads as hidden", async () => {
  const fake = await signedIn(cli, [ALICE], { channels: [channelList(ALICE)] });

  const { stdout } = await cli.run(["channel", "get"], { ...fake.options(), isTTY: true });

  expect(stdout).toContain("subscribers hidden");
});
