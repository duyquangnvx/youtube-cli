import { expect, onTestFinished, test } from "vitest";

import { cli } from "../cli.ts";
import { CHANNELS, channelList, googleError, startGoogle } from "../testing/google.ts";
import {
  noContent,
  PLAYLIST_ITEMS,
  playlistItemAnswer,
  playlistItemList,
  playlistItemStore,
  playlistList,
  PLAYLISTS,
} from "../testing/playlists.ts";
import { bodyOf, queryOf, routeOf } from "../testing/requests.ts";
import { ALICE, signedIn } from "../testing/signed-in.ts";

const BOOK = { id: "PLbook", title: "Book one", itemCount: 2 } as const;
const OTHERS = { id: "PLtheirs", channelId: "UCsomeoneelse000000000000" } as const;

const FIRST = { id: "PI1", playlistId: BOOK.id, position: 0, videoId: "vid-one" } as const;
const SECOND = { id: "PI2", playlistId: BOOK.id, position: 1, videoId: "vid-two" } as const;

const ADD = ["playlist", "item", "add", BOOK.id, "vid-one", "--account", ALICE.handle];
const REMOVE = ["playlist", "item", "remove", "PI1", "--account", ALICE.handle];

const lookups = <T>(count: number, answer: () => T): T[] => Array.from({ length: count }, answer);

test("playlist item add puts the Video at the end of the Playlist and returns its Playlist item", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
      [`POST ${PLAYLIST_ITEMS}`]: [
        playlistItemAnswer({
          id: "PInew",
          playlistId: BOOK.id,
          position: 2,
          videoId: "vid-one",
          title: "Chapter 1",
        }),
      ],
    },
  });

  const { exitCode, data } = await cli.run(ADD, fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: "PInew",
    playlistId: BOOK.id,
    position: 2,
    videoId: "vid-one",
    title: "Chapter 1",
  });
  const call = fake.requests.at(-1);
  expect(routeOf(call)).toBe(`POST ${PLAYLIST_ITEMS}`);
  expect(queryOf(call?.url)).toEqual({ part: "snippet" });
  expect(bodyOf(call)).toEqual({
    snippet: { playlistId: BOOK.id, resourceId: { kind: "youtube#video", videoId: "vid-one" } },
  });
});

test("playlist item add --position puts the Video at that place", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
      [`POST ${PLAYLIST_ITEMS}`]: [playlistItemAnswer({ ...FIRST, id: "PInew" })],
    },
  });

  const { exitCode, data } = await cli.run([...ADD, "--position", "0"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: "PInew", position: 0 });
  expect(bodyOf(fake.requests.at(-1))).toEqual({
    snippet: {
      playlistId: BOOK.id,
      resourceId: { kind: "youtube#video", videoId: "vid-one" },
      position: 0,
    },
  });
});

test("adding the same Video twice gives two Playlist items, and removing one leaves the other", async () => {
  const store = playlistItemStore();
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${PLAYLISTS}`]: () => playlistList([BOOK]), ...store.routes },
  });

  const first = await cli.run(ADD, fake.options());
  const again = await cli.run(ADD, fake.options());

  expect(first.data).toMatchObject({ id: "PInew1", position: 0, videoId: "vid-one" });
  expect(again.data).toMatchObject({ id: "PInew2", position: 1, videoId: "vid-one" });

  const removed = await cli.run(
    ["playlist", "item", "remove", "PInew1", "--account", ALICE.handle, "--confirm", "PInew1"],
    fake.options(),
  );

  expect(removed.exitCode).toBe(0);
  expect(removed.data).toMatchObject({ id: "PInew1", videoId: "vid-one" });

  const left = await cli.run(["playlist", "get", BOOK.id], fake.options());

  expect(left.data).toEqual([
    {
      id: "PInew2",
      playlistId: BOOK.id,
      position: 0,
      videoId: "vid-one",
      title: "Video vid-one",
    },
  ]);
});

test("playlist item add --dry-run shows the Playlist and Video and adds nothing", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${PLAYLISTS}`]: [playlistList([BOOK])] },
  });

  const { exitCode, data, dryRun } = await cli.run([...ADD, "--dry-run"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    playlist: { id: BOOK.id, title: BOOK.title, description: "", privacy: "private", itemCount: 2 },
    videoId: "vid-one",
  });
  expect(dryRun?.command).toContain("playlist item add PLbook vid-one");
  expect(fake.requests.map(routeOf)).not.toContain(`POST ${PLAYLIST_ITEMS}`);
});

test("playlist item add to another Channel's Playlist fails PLAYLIST_NOT_FOUND and adds nothing", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${PLAYLISTS}`]: [playlistList([OTHERS])] },
  });

  const { exitCode, error } = await cli.run(
    ["playlist", "item", "add", OTHERS.id, "vid-one", "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
  expect(error?.hint).toContain("may not show yet: re-run the same call in a few seconds");
  expect(fake.requests.map(routeOf)).not.toContain(`POST ${PLAYLIST_ITEMS}`);
});

test.each([
  ["playlistNotFound", "PLAYLIST_NOT_FOUND"],
  ["videoNotFound", "YOUTUBE_NOT_FOUND"],
])("playlist item add that YouTube answers %s fails %s", async (reason, code) => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
      [`POST ${PLAYLIST_ITEMS}`]: [googleError({ httpCode: 404, reason, message: "Not found." })],
    },
  });

  const { exitCode, error } = await cli.run(ADD, fake.options());

  expect(exitCode).toBe(3);
  expect(error?.code).toBe(code);
});

test("playlist item remove without --confirm fails CONFIRMATION_REQUIRED without a request", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(REMOVE, fake.options());

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("CONFIRMATION_REQUIRED");
  expect(fake.requests).toHaveLength(sent);
});

test("playlist item remove --dry-run shows which Playlist item it would remove and removes nothing", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList([FIRST])],
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
    },
  });

  const { exitCode, data, dryRun } = await cli.run([...REMOVE, "--dry-run"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual({ remove: { ...FIRST, title: "Video vid-one" } });
  expect(dryRun?.command).toContain("--confirm PI1");
  const lookup = fake.requests.find((request) => routeOf(request) === `GET ${PLAYLIST_ITEMS}`);
  expect(queryOf(lookup?.url)).toEqual({ part: "snippet", id: "PI1" });
  expect(fake.requests.map(routeOf)).not.toContain(`DELETE ${PLAYLIST_ITEMS}`);
});

test.each([
  ["remove", "--confirm", "PI1"],
  ["move", "--position", "0"],
])(
  "playlist item %s of a Playlist item YouTube does not know fails PLAYLIST_ITEM_NOT_FOUND",
  async (verb, flag, value) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: { [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList([])] },
    });

    const { exitCode, error } = await cli.run(
      ["playlist", "item", verb, "PI1", "--account", ALICE.handle, flag, value],
      fake.options(),
    );

    expect(exitCode).toBe(3);
    expect(error?.code).toBe("PLAYLIST_ITEM_NOT_FOUND");
    expect(error?.message).toContain("PI1");
    expect(error?.hint).toContain("may not show yet: re-run the same call in a few seconds");
  },
);

test.each([
  ["remove", "DELETE", "--confirm", "PI1", 1],
  ["move", "PUT", "--position", "1", 2],
])(
  "playlist item %s of a Playlist item removed after yt looked it up fails PLAYLIST_ITEM_NOT_FOUND",
  async (verb, method, flag, value, reads) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: {
        [`GET ${PLAYLIST_ITEMS}`]: lookups(reads, () => playlistItemList([FIRST])),
        [`GET ${PLAYLISTS}`]: lookups(reads, () => playlistList([BOOK])),
        [`${method} ${PLAYLIST_ITEMS}`]: [
          googleError({ httpCode: 404, reason: "playlistItemNotFound", message: "Gone." }),
        ],
      },
    });

    const { exitCode, error } = await cli.run(
      ["playlist", "item", verb, "PI1", "--account", ALICE.handle, flag, value],
      fake.options(),
    );

    expect(exitCode).toBe(3);
    expect(error?.code).toBe("PLAYLIST_ITEM_NOT_FOUND");
    expect(routeOf(fake.requests.at(-1))).toBe(`${method} ${PLAYLIST_ITEMS}`);
  },
);

test.each([
  ["remove", "--confirm", "PI1"],
  ["move", "--position", "0"],
])(
  "playlist item %s of an item in another Channel's Playlist fails PLAYLIST_NOT_FOUND",
  async (verb, flag, value) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: {
        [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList([{ ...FIRST, playlistId: OTHERS.id }])],
        [`GET ${PLAYLISTS}`]: [playlistList([OTHERS])],
      },
    });

    const { exitCode, error } = await cli.run(
      ["playlist", "item", verb, "PI1", "--account", ALICE.handle, flag, value],
      fake.options(),
    );

    expect(exitCode).toBe(3);
    expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
    expect(error?.message).toContain(OTHERS.id);
    expect(fake.requests.at(-1)?.method).toBe("GET");
  },
);

test("playlist item move re-sends the item's whole snippet at the new position, and playlist get shows the new order", async () => {
  const store = playlistItemStore([FIRST, SECOND]);
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${PLAYLISTS}`]: () => playlistList([BOOK]), ...store.routes },
  });

  const { exitCode, data } = await cli.run(
    ["playlist", "item", "move", "PI2", "--account", ALICE.handle, "--position", "0"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: "PI2", position: 0, videoId: "vid-two" });
  const call = fake.requests.at(-1);
  expect(routeOf(call)).toBe(`PUT ${PLAYLIST_ITEMS}`);
  expect(queryOf(call?.url)).toEqual({ part: "snippet" });
  expect(bodyOf(call)).toMatchObject({
    id: "PI2",
    snippet: {
      playlistId: BOOK.id,
      position: 0,
      resourceId: { kind: "youtube#video", videoId: "vid-two" },
      title: "Video vid-two",
      publishedAt: "2026-11-02T00:00:00Z",
    },
  });

  const order = await cli.run(["playlist", "get", BOOK.id], fake.options());

  expect(order.data).toMatchObject([
    { id: "PI2", position: 0, videoId: "vid-two" },
    { id: "PI1", position: 1, videoId: "vid-one" },
  ]);
});

test("playlist item move --dry-run shows the item with its old and new position and moves nothing", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList([SECOND])],
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
    },
  });

  const { exitCode, data, dryRun } = await cli.run(
    ["playlist", "item", "move", "PI2", "--account", ALICE.handle, "--position", "0", "--dry-run"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    item: { ...SECOND, title: "Video vid-two" },
    position: { from: 1, to: 0 },
  });
  expect(dryRun?.command).toContain("--position 0");
  expect(fake.requests.map(routeOf)).not.toContain(`PUT ${PLAYLIST_ITEMS}`);
});

test("with YT_TOKEN set, playlist item remove checks the item's Playlist against the Channel the token acts as", async () => {
  const google = await startGoogle({
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
    [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList([FIRST])],
    [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
    [`DELETE ${PLAYLIST_ITEMS}`]: [noContent],
  });
  onTestFinished(google.dispose);

  const { exitCode } = await cli.run(
    ["playlist", "item", "remove", "PI1", "--confirm", "PI1"],
    google.options({ YT_TOKEN: "ya29.from-env" }),
  );

  expect(exitCode).toBe(0);
  expect(google.requests.map(routeOf).toSorted()).toEqual(
    [
      `GET ${CHANNELS}`,
      `GET ${PLAYLIST_ITEMS}`,
      `GET ${PLAYLISTS}`,
      `DELETE ${PLAYLIST_ITEMS}`,
    ].toSorted(),
  );
});

test.each([
  [403, "playlistContainsMaximumNumberOfVideos", "YOUTUBE_FORBIDDEN", 5],
  [403, "playlistItemsNotAccessible", "YOUTUBE_FORBIDDEN", 5],
  [400, "playlistOperationUnsupported", "YOUTUBE_INVALID_VALUE", 2],
  [400, "videoAlreadyInAnotherSeriesPlaylist", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidResourceType", "YOUTUBE_INVALID_VALUE", 2],
])(
  "playlist item add that YouTube answers %i %s fails %s",
  async (httpCode, reason, code, exit) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: {
        [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
        [`POST ${PLAYLIST_ITEMS}`]: [googleError({ httpCode, reason, message: "Refused." })],
      },
    });

    const { exitCode, error } = await cli.run(ADD, fake.options());

    expect(exitCode).toBe(exit);
    expect(error?.code).toBe(code);
    expect(error?.details).toMatchObject({ reason });
  },
);

test("playlist item remove of an item in a Playlist YouTube will not show the Channel fails PLAYLIST_NOT_FOUND", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLIST_ITEMS}`]: [
        googleError({ httpCode: 403, reason: "playlistItemsNotAccessible", message: "Forbidden." }),
      ],
    },
  });

  const { exitCode, error } = await cli.run([...REMOVE, "--confirm", "PI1"], fake.options());

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
  expect(error?.message).toContain("PI1");
  expect(fake.requests.map(routeOf)).not.toContain(`DELETE ${PLAYLIST_ITEMS}`);
});
