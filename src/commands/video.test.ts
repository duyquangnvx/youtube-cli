import { expect, test } from "vitest";

import { cli } from "../cli.ts";
import { channelList, googleError, type GoogleAnswer } from "../testing/google.ts";
import { ALICE, signedIn } from "../testing/signed-in.ts";
import {
  PLAYLIST_ITEMS,
  playlistItemsPage,
  UPLOADS,
  uploadsList,
  videoList,
  VIDEOS,
  type VideoFixture,
} from "../testing/videos.ts";

interface Listed {
  readonly playlistItems: readonly GoogleAnswer[];
  readonly videos: readonly GoogleAnswer[];
  readonly calls?: number;
}

const withUploads = ({ playlistItems, videos, calls = 1 }: Listed) =>
  signedIn(cli, [ALICE], {
    channels: Array.from({ length: calls }, () => uploadsList()),
    routes: { [`GET ${PLAYLIST_ITEMS}`]: playlistItems, [`GET ${VIDEOS}`]: videos },
  });

const queryOf = (url: URL | undefined): Record<string, string> =>
  Object.fromEntries(url?.searchParams ?? []);

const PUBLIC: VideoFixture = {
  id: "vidPublic01",
  title: "Chapter 1",
  privacy: "public",
  publishedAt: "2026-11-20T12:00:00Z",
  duration: "PT1H2M3S",
  viewCount: 1500,
};

test("video list reads the Channel's uploads playlist and shows each Video's id, title, privacy, times, duration and views", async () => {
  const fake = await withUploads({
    playlistItems: [playlistItemsPage([PUBLIC])],
    videos: [videoList(PUBLIC)],
  });

  const { exitCode, data, next } = await cli.run(["video", "list"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual([
    {
      id: "vidPublic01",
      title: "Chapter 1",
      privacy: "public",
      publishedAt: "2026-11-20T12:00:00Z",
      durationSeconds: 3723,
      viewCount: 1500,
    },
  ]);
  expect(next).toBeUndefined();
  const [channels, items, videos] = fake.requests.slice(-3);
  expect(channels?.url.pathname).toBe("/youtube/v3/channels");
  expect(queryOf(channels?.url)).toEqual({ part: "contentDetails", mine: "true" });
  expect(items?.url.pathname).toBe("/youtube/v3/playlistItems");
  expect(queryOf(items?.url)).toEqual({
    part: "contentDetails",
    playlistId: UPLOADS,
    maxResults: "50",
  });
  expect(videos?.url.pathname).toBe("/youtube/v3/videos");
  expect(queryOf(videos?.url)).toEqual({
    part: "snippet,status,statistics,contentDetails,processingDetails",
    id: "vidPublic01",
  });
});

const numbered = (count: number, from = 1): VideoFixture[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `vid${String(from + index).padStart(8, "0")}`,
  }));

test("video list pages through the uploads with agentcli's Cursor, resuming at YouTube's page token", async () => {
  const first: VideoFixture = { id: "vid00000001" };
  const second: VideoFixture = { id: "vid00000002" };
  const third: VideoFixture = { id: "vid00000003" };
  const fake = await withUploads({
    calls: 2,
    playlistItems: [playlistItemsPage([first, second], "TOKEN-2"), playlistItemsPage([third])],
    videos: [videoList(first, second), videoList(third)],
  });

  const page1 = await cli.run(["video", "list", "--limit", "2"], fake.options());
  const page2 = await cli.run(
    ["video", "list", "--limit", "2", "--cursor", page1.next?.cursor ?? ""],
    fake.options(),
  );

  expect(page1.exitCode).toBe(0);
  expect(page1.data).toMatchObject([{ id: first.id }, { id: second.id }]);
  expect(page1.next).toEqual({
    command: "yt video list --limit 2 --cursor TOKEN-2",
    cursor: "TOKEN-2",
  });
  expect(page2.exitCode).toBe(0);
  expect(page2.data).toMatchObject([{ id: third.id }]);
  expect(page2.next).toBeUndefined();
  const pageCalls = fake.requests.filter((request) =>
    request.url.pathname.endsWith("/playlistItems"),
  );
  expect(pageCalls.map((request) => queryOf(request.url))).toEqual([
    { part: "contentDetails", playlistId: UPLOADS, maxResults: "2" },
    { part: "contentDetails", playlistId: UPLOADS, maxResults: "2", pageToken: "TOKEN-2" },
  ]);
});

test("a --limit above YouTube's 50 a page reads several of YouTube's pages in one call", async () => {
  const fifty = numbered(50);
  const ten = numbered(10, 51);
  const fake = await withUploads({
    playlistItems: [playlistItemsPage(fifty, "TOKEN-51"), playlistItemsPage(ten, "TOKEN-61")],
    videos: [videoList(...fifty), videoList(...ten)],
  });

  const { exitCode, data, next } = await cli.run(
    ["video", "list", "--limit", "60"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toHaveLength(60);
  expect(next?.cursor).toBe("TOKEN-61");
  const pageCalls = fake.requests.filter((request) =>
    request.url.pathname.endsWith("/playlistItems"),
  );
  expect(pageCalls.map((request) => queryOf(request.url).maxResults)).toEqual(["50", "10"]);
  const videoCalls = fake.requests.filter((request) => request.url.pathname.endsWith("/videos"));
  expect(videoCalls.map((request) => queryOf(request.url).id?.split(",").length)).toEqual([50, 10]);
});

const UNLISTED: VideoFixture = { id: "vidUnlisted", privacy: "unlisted" };
const PRIVATE: VideoFixture = {
  id: "vidPrivate1",
  privacy: "private",
  publishedAt: "2026-11-02T08:00:00Z",
};
const SCHEDULED: VideoFixture = {
  id: "vidSchedule",
  privacy: "private",
  publishAt: "2026-12-24T18:00:00Z",
  publishedAt: "2026-11-25T08:00:00Z",
};
const EVERY_PRIVACY = [PUBLIC, UNLISTED, PRIVATE, SCHEDULED];

test.each([
  ["public", PUBLIC.id],
  ["unlisted", UNLISTED.id],
  ["private", PRIVATE.id],
  ["scheduled", SCHEDULED.id],
])("--privacy %s keeps only those Videos", async (privacy, id) => {
  const fake = await withUploads({
    playlistItems: [playlistItemsPage(EVERY_PRIVACY)],
    videos: [videoList(...EVERY_PRIVACY)],
  });

  const { exitCode, data } = await cli.run(["video", "list", "--privacy", privacy], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject([{ id, privacy }]);
});

test("a Scheduled Video is told apart from a private one by its scheduled time, with no publish time", async () => {
  const fake = await withUploads({
    playlistItems: [playlistItemsPage([PRIVATE, SCHEDULED])],
    videos: [videoList(PRIVATE, SCHEDULED)],
  });

  const { data } = await cli.run(["video", "list"], fake.options());

  expect(data).toEqual([
    {
      id: PRIVATE.id,
      title: `Video ${PRIVATE.id}`,
      privacy: "private",
      publishedAt: "2026-11-02T08:00:00Z",
      durationSeconds: 253,
      viewCount: 0,
    },
    {
      id: SCHEDULED.id,
      title: `Video ${SCHEDULED.id}`,
      privacy: "scheduled",
      scheduledAt: "2026-12-24T18:00:00Z",
      durationSeconds: 253,
      viewCount: 0,
    },
  ]);
});

test("video list --help says a filtered page can hold fewer Videos than --limit while next is set", async () => {
  const { stdout } = await cli.run(["video", "list", "--help"], {});

  expect(stdout).toContain("can hold fewer than --limit Videos, or none, while next is set");
  expect(stdout).toContain("follow next until it is gone");
});

test("with --privacy a page holds only the matching Videos of the uploads it read, and keeps the cursor", async () => {
  const fake = await withUploads({
    playlistItems: [playlistItemsPage([PUBLIC, SCHEDULED], "TOKEN-3")],
    videos: [videoList(PUBLIC, SCHEDULED)],
  });

  const { data, next } = await cli.run(
    ["video", "list", "--privacy", "unlisted", "--limit", "2"],
    fake.options(),
  );

  expect(data).toEqual([]);
  expect(next?.cursor).toBe("TOKEN-3");
});

test("an upload YouTube no longer returns from videos.list is left out of the list", async () => {
  const gone: VideoFixture = { id: "vidDeleted1" };
  const fake = await withUploads({
    playlistItems: [playlistItemsPage([gone, PUBLIC])],
    videos: [videoList(PUBLIC)],
  });

  const { data } = await cli.run(["video", "list"], fake.options());

  expect(data).toMatchObject([{ id: PUBLIC.id }]);
});

test("a cursor YouTube rejects fails YOUTUBE_INVALID_VALUE", async () => {
  const fake = await withUploads({
    playlistItems: [
      googleError({ httpCode: 400, reason: "invalidPageToken", message: "Bad page token." }),
    ],
    videos: [],
  });

  const { exitCode, error } = await cli.run(
    ["video", "list", "--cursor", "not-a-token"],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("YOUTUBE_INVALID_VALUE");
  expect(error?.details).toMatchObject({ reason: "invalidPageToken" });
});

test("video list on a sign-in that maps to no Channel fails CHANNEL_NOT_FOUND", async () => {
  const fake = await signedIn(cli, [ALICE], { channels: [channelList()] });

  const { exitCode, error } = await cli.run(["video", "list"], fake.options());

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("CHANNEL_NOT_FOUND");
  expect(error?.hint).toContain("yt auth login");
});

test("on a terminal video list prints one line per Video", async () => {
  const fake = await withUploads({
    playlistItems: [playlistItemsPage([PUBLIC, SCHEDULED])],
    videos: [videoList(PUBLIC, { ...SCHEDULED, title: "Chapter 2", duration: "PT59S" })],
  });

  const { stdout } = await cli.run(["video", "list"], { ...fake.options(), isTTY: true });

  expect(stdout.trimEnd().split("\n")).toEqual([
    "vidPublic01  public  1:02:03  1,500 views  published 2026-11-20T12:00:00Z  Chapter 1",
    "vidSchedule  scheduled  0:59  0 views  scheduled for 2026-12-24T18:00:00Z  Chapter 2",
  ]);
});

const getting = (video: GoogleAnswer) =>
  signedIn(cli, [ALICE], { routes: { [`GET ${VIDEOS}`]: [video] } });

test("video get returns the Video's full metadata, statistics and processing status", async () => {
  const fake = await getting(
    videoList({
      id: "vidChapter1",
      title: "Chapter 1",
      description: "The first chapter.",
      tags: ["audiobook", "chapter"],
      categoryId: "24",
      defaultLanguage: "vi",
      defaultAudioLanguage: "vi",
      privacy: "private",
      publishAt: "2026-12-24T18:00:00Z",
      duration: "PT25M",
      madeForKids: false,
      viewCount: 0,
      likeCount: 0,
      commentCount: 0,
      uploadStatus: "processed",
      processingStatus: "succeeded",
    }),
  );

  const { exitCode, data } = await cli.run(["video", "get", "vidChapter1"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: "vidChapter1",
    title: "Chapter 1",
    description: "The first chapter.",
    tags: ["audiobook", "chapter"],
    categoryId: "24",
    language: "vi",
    audioLanguage: "vi",
    privacy: "scheduled",
    scheduledAt: "2026-12-24T18:00:00Z",
    madeForKids: false,
    durationSeconds: 1500,
    viewCount: 0,
    likeCount: 0,
    commentCount: 0,
    uploadStatus: "processed",
    processingStatus: "succeeded",
  });
  expect(queryOf(fake.requests.at(-1)?.url)).toEqual({
    part: "snippet,status,statistics,contentDetails,processingDetails",
    id: "vidChapter1",
  });
});

test("video get reports unset languages, hidden likes and comments that are off as null", async () => {
  const fake = await getting(videoList({ id: "vidPlain001" }));

  const { data } = await cli.run(["video", "get", "vidPlain001"], fake.options());

  expect(data).toMatchObject({
    tags: [],
    language: null,
    audioLanguage: null,
    likeCount: null,
    commentCount: null,
  });
});

test("video get of a Video YouTube has not yet judged made for kids or not reports madeForKids as null", async () => {
  const fake = await getting(videoList({ id: "vidFresh001", madeForKids: "unset" }));

  const { exitCode, data } = await cli.run(["video", "get", "vidFresh001"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ madeForKids: null });
});

test.each([
  ["PT45S", 45],
  ["PT4M13S", 253],
  ["PT2H", 7200],
  ["P1DT2H3M4S", 93_784],
  ["P0D", 0],
])(
  "a duration of %s reads as %i seconds, a Short's as any other Video's",
  async (duration, seconds) => {
    const fake = await getting(videoList({ id: "vidShort001", duration }));

    const { data } = await cli.run(["video", "get", "vidShort001"], fake.options());

    expect(data).toMatchObject({ durationSeconds: seconds });
  },
);

test.each(["PT", "P", "PT4M13", "4M13S", "PT1.5S", "P1M"])(
  "a duration of %s fails YOUTUBE_INVALID",
  async (duration) => {
    const fake = await getting(videoList({ id: "vidOdd00001", duration }));

    const { exitCode, error } = await cli.run(["video", "get", "vidOdd00001"], fake.options());

    expect(exitCode).toBe(1);
    expect(error?.code).toBe("YOUTUBE_INVALID");
  },
);

test("video get on an id YouTube does not know fails YOUTUBE_NOT_FOUND", async () => {
  const fake = await getting(videoList());

  const { exitCode, error } = await cli.run(["video", "get", "vidUnknown1"], fake.options());

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("YOUTUBE_NOT_FOUND");
  expect(error?.message).toContain("vidUnknown1");
  expect(error?.details).toEqual({ id: "vidUnknown1" });
  expect(error?.hint).toContain("yt video list");
});

test("video get on an id that is not one fails INVALID_INPUT before calling YouTube", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(["video", "get", "vidA,vidB"], fake.options());

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_INPUT");
  expect(fake.requests).toHaveLength(sent);
});

test("on a terminal video get prints the metadata as text", async () => {
  const fake = await getting(
    videoList({
      ...PUBLIC,
      description: "The first chapter.",
      tags: ["audiobook"],
      likeCount: 12,
      commentCount: 3,
    }),
  );

  const { stdout } = await cli.run(["video", "get", PUBLIC.id], {
    ...fake.options(),
    isTTY: true,
  });

  expect(stdout.trimEnd()).toBe(
    [
      "Chapter 1 (vidPublic01)",
      "public · published 2026-11-20T12:00:00Z · 1:02:03 · not made for kids",
      "1,500 views · 12 likes · 3 comments",
      "category 22 · language unset · audio unset",
      "upload processed · processing succeeded",
      "tags: audiobook",
      "",
      "The first chapter.",
    ].join("\n"),
  );
});
