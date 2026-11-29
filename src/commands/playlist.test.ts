import { expect, onTestFinished, test } from "vitest";

import { cli } from "../cli.ts";
import { CHANNELS, channelList, googleError, startGoogle } from "../testing/google.ts";
import {
  noContent,
  PLAYLIST_ITEMS,
  playlistAnswer,
  playlistItemList,
  playlistList,
  PLAYLISTS,
} from "../testing/playlists.ts";
import { ALICE, signedIn } from "../testing/signed-in.ts";

const queryOf = (url: URL | undefined): Readonly<Record<string, string>> =>
  Object.fromEntries(url?.searchParams ?? []);

const routeOf = (request: { readonly method: string; readonly url: URL } | undefined): string =>
  `${request?.method} ${request?.url.origin}${request?.url.pathname}`;

const bodyOf = (request: { readonly body: string | undefined } | undefined): unknown =>
  request?.body === undefined ? undefined : JSON.parse(request.body);

const BOOK = {
  id: "PLbook",
  title: "Book one",
  description: "Every chapter, in order.",
  privacy: "unlisted",
  itemCount: 3,
  defaultLanguage: "vi",
} as const;

test("playlist list shows each Playlist's id, title, description, privacy and item count", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [
        playlistList([
          {
            id: "PL1",
            title: "Book one",
            description: "Chapters",
            privacy: "public",
            itemCount: 12,
          },
          { id: "PL2", title: "Drafts", privacy: "private" },
        ]),
      ],
    },
  });

  const { exitCode, data } = await cli.run(["playlist", "list"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual([
    { id: "PL1", title: "Book one", description: "Chapters", privacy: "public", itemCount: 12 },
    { id: "PL2", title: "Drafts", description: "", privacy: "private", itemCount: 0 },
  ]);
  const call = fake.requests.at(-1);
  expect(routeOf(call)).toBe(`GET ${PLAYLISTS}`);
  expect(queryOf(call?.url)).toEqual({
    part: "snippet,status,contentDetails",
    mine: "true",
    maxResults: "50",
  });
});

test("playlist list hands back a Cursor while YouTube has more, and --cursor resumes from it", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [
        playlistList([{ id: "PL1" }, { id: "PL2" }], { nextPageToken: "CAIQAA" }),
        playlistList([{ id: "PL3" }]),
      ],
    },
  });

  const first = await cli.run(["playlist", "list", "--limit", "2"], fake.options());

  expect(first.exitCode).toBe(0);
  expect(first.data).toMatchObject([{ id: "PL1" }, { id: "PL2" }]);
  expect(first.next).toEqual({
    command: "yt playlist list --limit 2 --cursor CAIQAA",
    cursor: "CAIQAA",
  });
  expect(queryOf(fake.requests.at(-1)?.url)).toMatchObject({ maxResults: "2" });

  const second = await cli.run(
    ["playlist", "list", "--limit", "2", "--cursor", "CAIQAA"],
    fake.options(),
  );

  expect(second.exitCode).toBe(0);
  expect(second.data).toMatchObject([{ id: "PL3" }]);
  expect(second.next).toBeUndefined();
  expect(queryOf(fake.requests.at(-1)?.url)).toMatchObject({ pageToken: "CAIQAA" });
});

test("playlist list --limit above YouTube's page size of 50 reads several pages", async () => {
  const fifty = Array.from({ length: 50 }, (_, index) => ({ id: `PL${index}` }));
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [
        playlistList(fifty, { nextPageToken: "CDIQAA" }),
        playlistList([{ id: "PL50" }, { id: "PL51" }], { nextPageToken: "CDQQAA" }),
      ],
    },
  });
  const sent = fake.requests.length;

  const { exitCode, data, next } = await cli.run(
    ["playlist", "list", "--limit", "52"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toHaveLength(52);
  expect(next?.cursor).toBe("CDQQAA");
  expect(fake.requests.slice(sent).map(({ url }) => queryOf(url))).toEqual([
    expect.objectContaining({ maxResults: "50" }),
    expect.objectContaining({ maxResults: "2", pageToken: "CDIQAA" }),
  ]);
});

test("a --cursor YouTube does not know fails YOUTUBE_INVALID_VALUE", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [
        googleError({ httpCode: 400, reason: "invalidPageToken", message: "Bad token." }),
      ],
    },
  });

  const { exitCode, error } = await cli.run(
    ["playlist", "list", "--cursor", "nope"],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("YOUTUBE_INVALID_VALUE");
  expect(error?.details).toMatchObject({ reason: "invalidPageToken" });
});

test("on a terminal playlist list prints one line per Playlist", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${PLAYLISTS}`]: [playlistList([BOOK])] },
  });

  const { stdout } = await cli.run(["playlist", "list"], { ...fake.options(), isTTY: true });

  expect(stdout.trimEnd()).toBe("PLbook  unlisted  3 items  Book one");
});

const CHAPTERS = [
  { id: "PI0", playlistId: "PLbook", position: 0, videoId: "vid-one", title: "Chapter 1" },
  { id: "PI1", playlistId: "PLbook", position: 1, videoId: "vid-two", title: "Chapter 2" },
  { id: "PI2", playlistId: "PLbook", position: 2, videoId: "vid-one", title: "Chapter 1" },
] as const;

const OTHERS = { ...BOOK, id: "PLtheirs", channelId: "UCsomeoneelse000000000000" } as const;

test("playlist get lists the Playlist items in order with their positions and Videos", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
      [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList(CHAPTERS)],
    },
  });

  const { exitCode, data } = await cli.run(["playlist", "get", "PLbook"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual(CHAPTERS);
  const call = fake.requests.at(-1);
  expect(routeOf(call)).toBe(`GET ${PLAYLIST_ITEMS}`);
  expect(queryOf(call?.url)).toEqual({ part: "snippet", playlistId: "PLbook", maxResults: "50" });
});

test("playlist get pages its Playlist items with a Cursor", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK]), playlistList([BOOK])],
      [`GET ${PLAYLIST_ITEMS}`]: [
        playlistItemList(CHAPTERS.slice(0, 2), { nextPageToken: "CAIQAA" }),
        playlistItemList(CHAPTERS.slice(2)),
      ],
    },
  });

  const first = await cli.run(["playlist", "get", "PLbook", "--limit", "2"], fake.options());
  const second = await cli.run(
    ["playlist", "get", "PLbook", "--limit", "2", "--cursor", "CAIQAA"],
    fake.options(),
  );

  expect(first.data).toMatchObject([{ position: 0 }, { position: 1 }]);
  expect(first.next?.command).toBe("yt playlist get PLbook --limit 2 --cursor CAIQAA");
  expect(second.data).toMatchObject([{ position: 2 }]);
  expect(second.next).toBeUndefined();
  expect(queryOf(fake.requests.at(-1)?.url)).toMatchObject({
    playlistId: "PLbook",
    pageToken: "CAIQAA",
  });
});

test.each([
  ["YouTube does not know", "PLgone", playlistList([])],
  ["is another Channel's", OTHERS.id, playlistList([OTHERS])],
])(
  "playlist get of a Playlist that %s fails PLAYLIST_NOT_FOUND without reading items",
  async (_case, id, lookup) => {
    const fake = await signedIn(cli, [ALICE], { routes: { [`GET ${PLAYLISTS}`]: [lookup] } });

    const { exitCode, error } = await cli.run(["playlist", "get", id], fake.options());

    expect(exitCode).toBe(3);
    expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
    expect(error?.message).toContain(id);
    expect(routeOf(fake.requests.at(-1))).toBe(`GET ${PLAYLISTS}`);
  },
);

test("on a terminal playlist get prints each position with its Video", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
      [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList(CHAPTERS.slice(0, 2))],
    },
  });

  const { stdout } = await cli.run(["playlist", "get", "PLbook"], {
    ...fake.options(),
    isTTY: true,
  });

  expect(stdout.trimEnd()).toBe("0  vid-one  Chapter 1  (PI0)\n1  vid-two  Chapter 2  (PI1)");
});

test("playlist create sends the title, description and privacy and returns the new Playlist", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`POST ${PLAYLISTS}`]: [
        playlistAnswer({ id: "PLnew", title: "Book two", description: "Soon", privacy: "public" }),
      ],
    },
  });

  const { exitCode, data } = await cli.run(
    [
      "playlist",
      "create",
      "--account",
      ALICE.handle,
      "--title",
      "Book two",
      "--description",
      "Soon",
      "--privacy",
      "public",
    ],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: "PLnew",
    title: "Book two",
    description: "Soon",
    privacy: "public",
  });
  const call = fake.requests.at(-1);
  expect(routeOf(call)).toBe(`POST ${PLAYLISTS}`);
  expect(queryOf(call?.url)).toEqual({ part: "snippet,status" });
  expect(call?.contentType).toBe("application/json");
  expect(bodyOf(call)).toEqual({
    snippet: { title: "Book two", description: "Soon" },
    status: { privacyStatus: "public" },
  });
});

test("playlist create with no privacy given makes a private Playlist with no description", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`POST ${PLAYLISTS}`]: [playlistAnswer({ id: "PLnew", title: "Book two" })] },
  });

  const { exitCode } = await cli.run(
    ["playlist", "create", "--account", ALICE.id, "--title", "Book two"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(bodyOf(fake.requests.at(-1))).toEqual({
    snippet: { title: "Book two", description: "" },
    status: { privacyStatus: "private" },
  });
});

test("playlist create --dry-run shows the Playlist it would create and sends nothing", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, data, dryRun } = await cli.run(
    ["playlist", "create", "--account", ALICE.handle, "--title", "Book two", "--dry-run"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({ create: { title: "Book two", description: "", privacy: "private" } });
  expect(dryRun?.command).toContain("yt playlist create");
  expect(fake.requests).toHaveLength(sent);
});

test("playlist create without --account fails ACCOUNT_REQUIRED even with one Channel signed in", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["playlist", "create", "--title", "Book two"],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("ACCOUNT_REQUIRED");
  expect(fake.requests).toHaveLength(sent);
});

test("playlist update --title sends the title and keeps the description, privacy and language", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK]), playlistList([BOOK])],
      [`PUT ${PLAYLISTS}`]: [playlistAnswer({ ...BOOK, title: "Book one, read aloud" })],
    },
  });

  const { exitCode, data } = await cli.run(
    ["playlist", "update", "PLbook", "--account", ALICE.handle, "--title", "Book one, read aloud"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: "PLbook",
    title: "Book one, read aloud",
    description: BOOK.description,
    privacy: BOOK.privacy,
  });
  const [read, write] = fake.requests.slice(-2);
  expect(routeOf(read)).toBe(`GET ${PLAYLISTS}`);
  expect(queryOf(read?.url)).toEqual({ part: "snippet,status,contentDetails", id: "PLbook" });
  expect(routeOf(write)).toBe(`PUT ${PLAYLISTS}`);
  expect(queryOf(write?.url)).toEqual({ part: "snippet,status" });
  expect(bodyOf(write)).toMatchObject({
    id: "PLbook",
    snippet: {
      title: "Book one, read aloud",
      description: BOOK.description,
      defaultLanguage: BOOK.defaultLanguage,
    },
    status: { privacyStatus: BOOK.privacy },
  });
});

test("playlist update keeps the fields of each part it does not change, as YouTube replaces whole parts", async () => {
  const kept = { ...BOOK, tags: ["audiobook", "vi"], podcastStatus: "enabled" } as const;
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([kept]), playlistList([kept])],
      [`PUT ${PLAYLISTS}`]: [playlistAnswer({ ...kept, privacy: "public" })],
    },
  });

  const { exitCode } = await cli.run(
    ["playlist", "update", "PLbook", "--account", ALICE.handle, "--privacy", "public"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(bodyOf(fake.requests.at(-1))).toMatchObject({
    snippet: { title: BOOK.title, tags: ["audiobook", "vi"] },
    status: { privacyStatus: "public", podcastStatus: "enabled" },
  });
});

test("playlist update --dry-run shows each changed field's old and new value and sends no change", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${PLAYLISTS}`]: [playlistList([BOOK])] },
  });

  const { exitCode, data } = await cli.run(
    [
      "playlist",
      "update",
      "PLbook",
      "--account",
      ALICE.handle,
      "--privacy",
      "public",
      "--description",
      "",
      "--dry-run",
    ],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: "PLbook",
    changes: {
      description: { from: BOOK.description, to: "" },
      privacy: { from: BOOK.privacy, to: "public" },
    },
  });
  expect(fake.requests.at(-1)?.method).toBe("GET");
});

test("playlist update with no field to change fails INVALID_INPUT without a request", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["playlist", "update", "PLbook", "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_INPUT");
  expect(fake.requests).toHaveLength(sent);
});

test.each([
  ["update", "YouTube does not know", "PLgone", playlistList([]), ["--title", "x"]],
  ["update", "is another Channel's", OTHERS.id, playlistList([OTHERS]), ["--title", "x"]],
  ["delete", "YouTube does not know", "PLgone", playlistList([]), ["--confirm", "PLgone"]],
  ["delete", "is another Channel's", OTHERS.id, playlistList([OTHERS]), ["--confirm", OTHERS.id]],
])(
  "playlist %s of a Playlist that %s fails PLAYLIST_NOT_FOUND, dry run included, and changes nothing",
  async (verb, _case, id, lookup, flags) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: { [`GET ${PLAYLISTS}`]: [lookup, lookup] },
    });

    for (const dryRun of [["--dry-run"], []]) {
      const { exitCode, error } = await cli.run(
        ["playlist", verb, id, "--account", ALICE.handle, ...flags, ...dryRun],
        fake.options(),
      );

      expect(exitCode).toBe(3);
      expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
      expect(error?.message).toContain(id);
      expect(fake.requests.at(-1)?.method).toBe("GET");
    }
  },
);

test.each([
  ["update", "PUT", ["--title", "x"]],
  ["delete", "DELETE", ["--confirm", BOOK.id]],
])(
  "playlist %s that YouTube refuses with playlistForbidden fails YOUTUBE_FORBIDDEN",
  async (verb, method, flags) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: {
        [`GET ${PLAYLISTS}`]: [playlistList([BOOK]), playlistList([BOOK])],
        [`${method} ${PLAYLISTS}`]: [
          googleError({ httpCode: 403, reason: "playlistForbidden", message: "Forbidden." }),
        ],
      },
    });

    const { exitCode, error } = await cli.run(
      ["playlist", verb, BOOK.id, "--account", ALICE.handle, ...flags],
      fake.options(),
    );

    expect(exitCode).toBe(5);
    expect(error?.code).toBe("YOUTUBE_FORBIDDEN");
    expect(error?.details).toMatchObject({ httpCode: 403, reason: "playlistForbidden" });
    expect(error?.message).toContain(`${method} /playlists`);
  },
);

test("a write YouTube answers with a body yt cannot read fails YOUTUBE_INVALID naming the call", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`POST ${PLAYLISTS}`]: [{ body: { id: 7 } }] },
  });

  const { exitCode, error } = await cli.run(
    ["playlist", "create", "--account", ALICE.handle, "--title", "Book two"],
    fake.options(),
  );

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_INVALID");
  expect(error?.message).toContain("POST /playlists");
});

test("playlist delete without --confirm fails CONFIRMATION_REQUIRED without a request", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["playlist", "delete", "PLbook", "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("CONFIRMATION_REQUIRED");
  expect(fake.requests).toHaveLength(sent);
});

test("playlist delete with a --confirm naming another Playlist fails CONFIRMATION_MISMATCH without a request", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["playlist", "delete", "PLbook", "--account", ALICE.handle, "--confirm", "PLother"],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("CONFIRMATION_MISMATCH");
  expect(fake.requests).toHaveLength(sent);
});

test("playlist delete --confirm <id> deletes the Playlist and returns what it was", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
      [`DELETE ${PLAYLISTS}`]: [noContent],
    },
  });

  const { exitCode, data } = await cli.run(
    ["playlist", "delete", "PLbook", "--account", ALICE.handle, "--confirm", "PLbook"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: "PLbook",
    title: BOOK.title,
    description: BOOK.description,
    privacy: BOOK.privacy,
    itemCount: BOOK.itemCount,
  });
  const call = fake.requests.at(-1);
  expect(routeOf(call)).toBe(`DELETE ${PLAYLISTS}`);
  expect(queryOf(call?.url)).toEqual({ id: "PLbook" });
});

test("playlist delete --dry-run shows which Playlist would be deleted and deletes nothing", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${PLAYLISTS}`]: [playlistList([BOOK])] },
  });

  const { exitCode, data, dryRun } = await cli.run(
    ["playlist", "delete", "PLbook", "--account", ALICE.handle, "--dry-run"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ delete: { id: "PLbook", title: BOOK.title } });
  expect(dryRun?.command).toContain("--confirm PLbook");
  expect(fake.requests.at(-1)?.method).toBe("GET");
});

test.each([
  ["get", "GET", PLAYLIST_ITEMS, [] as string[]],
  ["update", "PUT", PLAYLISTS, ["--account", ALICE.handle, "--title", "x"]],
  ["delete", "DELETE", PLAYLISTS, ["--account", ALICE.handle, "--confirm", BOOK.id]],
])(
  "playlist %s of a Playlist deleted after yt looked it up fails PLAYLIST_NOT_FOUND",
  async (verb, method, url, flags) => {
    const gone = googleError({ httpCode: 404, reason: "playlistNotFound", message: "Gone." });
    const fake = await signedIn(cli, [ALICE], {
      routes: {
        [`GET ${PLAYLISTS}`]: [playlistList([BOOK]), playlistList([BOOK])],
        [`${method} ${url}`]: [gone],
      },
    });

    const { exitCode, error } = await cli.run(
      ["playlist", verb, BOOK.id, ...flags],
      fake.options(),
    );

    expect(exitCode).toBe(3);
    expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
    expect(routeOf(fake.requests.at(-1))).toBe(`${method} ${url}`);
  },
);

const YT_TOKEN = "ya29.from-env";

test("with YT_TOKEN set, playlist get asks YouTube which Channel the token acts as to check the Playlist is its own", async () => {
  const google = await startGoogle({
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
    [`GET ${PLAYLISTS}`]: [playlistList([BOOK])],
    [`GET ${PLAYLIST_ITEMS}`]: [playlistItemList(CHAPTERS)],
  });
  onTestFinished(google.dispose);

  const { exitCode, data } = await cli.run(
    ["playlist", "get", BOOK.id],
    google.options({ YT_TOKEN }),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual(CHAPTERS);
  expect(google.requests.map(routeOf).toSorted()).toEqual(
    [`GET ${CHANNELS}`, `GET ${PLAYLISTS}`, `GET ${PLAYLIST_ITEMS}`].toSorted(),
  );
  expect(google.requests.every(({ authorization }) => authorization === `Bearer ${YT_TOKEN}`)).toBe(
    true,
  );
});

test("with YT_TOKEN set, playlist get of another Channel's Playlist fails PLAYLIST_NOT_FOUND", async () => {
  const google = await startGoogle({
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
    [`GET ${PLAYLISTS}`]: [playlistList([OTHERS])],
  });
  onTestFinished(google.dispose);

  const { exitCode, error } = await cli.run(
    ["playlist", "get", OTHERS.id],
    google.options({ YT_TOKEN }),
  );

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
  expect(google.requests.map(routeOf)).not.toContain(`GET ${PLAYLIST_ITEMS}`);
});
