import { mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";

import { cli } from "../cli.ts";
import { googleError, type GoogleAnswer, type GoogleRequest } from "../testing/google.ts";
import { bodyOf, queryOf, routeOf } from "../testing/requests.ts";
import { ALICE, signedIn } from "../testing/signed-in.ts";
import { deleted, thumbnailSet, THUMBNAILS_SET, updatedVideo } from "../testing/video-edit.ts";
import { videoList, VIDEOS, type VideoFixture } from "../testing/videos.ts";

const ACCOUNT = ["--account", ALICE.handle];

const SCHEDULED: VideoFixture = {
  id: "vidSchedule",
  title: "Chapter 2",
  description: "The second chapter.",
  tags: ["audiobook", "chapter"],
  categoryId: "24",
  defaultLanguage: "vi",
  privacy: "private",
  publishAt: "2026-12-24T18:00:00Z",
  publishedAt: "2026-11-25T08:00:00Z",
};

interface Editing {
  readonly reads?: readonly GoogleAnswer[];
  readonly put?: readonly GoogleAnswer[];
}

const editing = ({ reads = [], put = [] }: Editing) =>
  signedIn(cli, [ALICE], {
    routes: { [`GET ${VIDEOS}`]: reads, [`PUT ${VIDEOS}`]: put },
  });

const writesOf = (requests: readonly GoogleRequest[]): readonly GoogleRequest[] =>
  requests.filter((request) => request.method !== "GET" && !request.url.host.startsWith("oauth2"));

test("video update --title sends the snippet and status whole, keeping the description, tags and schedule", async () => {
  const fake = await editing({
    reads: [videoList(SCHEDULED), videoList(SCHEDULED)],
    put: [updatedVideo({ ...SCHEDULED, title: "Chapter 2, read aloud" })],
  });

  const { exitCode, data } = await cli.run(
    ["video", "update", SCHEDULED.id, "--title", "Chapter 2, read aloud", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    id: SCHEDULED.id,
    title: "Chapter 2, read aloud",
    description: "The second chapter.",
    privacy: "scheduled",
    scheduledAt: "2026-12-24T18:00:00Z",
  });
  const [put] = writesOf(fake.requests);
  expect(routeOf(put)).toBe(`PUT ${VIDEOS}`);
  expect(queryOf(put?.url)).toEqual({ part: "snippet,status" });
  expect(bodyOf(put)).toMatchObject({
    id: SCHEDULED.id,
    snippet: {
      title: "Chapter 2, read aloud",
      description: "The second chapter.",
      tags: ["audiobook", "chapter"],
      categoryId: "24",
      defaultLanguage: "vi",
    },
    status: { privacyStatus: "private", publishAt: "2026-12-24T18:00:00Z", license: "youtube" },
  });
});

const PUBLIC: VideoFixture = {
  id: "vidPublic01",
  title: "Chapter 1",
  description: "The first chapter.",
  tags: ["audiobook"],
  privacy: "public",
  publishedAt: "2026-11-20T12:00:00Z",
};

const PRIVATE: VideoFixture = { id: "vidPrivate1", privacy: "private" };

test("video update --dry-run lists each changed field's old and new value, leaves out fields passed with their current value, and writes nothing", async () => {
  const fake = await editing({ reads: [videoList(SCHEDULED)] });

  const { exitCode, data, stderr } = await cli.run(
    [
      "video",
      "update",
      SCHEDULED.id,
      "--title",
      "Chapter 2, read aloud",
      "--tags",
      "audiobook,vi",
      "--publish-at",
      "2026-12-31T12:00:00Z",
      "--description",
      "The second chapter.",
      "--no-made-for-kids",
      "--dry-run",
      ...ACCOUNT,
    ],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: SCHEDULED.id,
    changes: {
      title: { from: "Chapter 2", to: "Chapter 2, read aloud" },
      tags: { from: ["audiobook", "chapter"], to: ["audiobook", "vi"] },
      schedule: {
        from: { privacy: "scheduled", scheduledAt: "2026-12-24T18:00:00Z" },
        to: { privacy: "scheduled", scheduledAt: "2026-12-31T12:00:00Z" },
      },
    },
  });
  expect(stderr).toContain('"dryRun"');
  expect(writesOf(fake.requests)).toEqual([]);
});

test("video update --publish-at reschedules a Scheduled Video, sending privacyStatus private with the new time", async () => {
  const rescheduled = { ...SCHEDULED, publishAt: "2026-12-31T12:00:00Z" };
  const fake = await editing({
    reads: [videoList(SCHEDULED), videoList(SCHEDULED)],
    put: [updatedVideo(rescheduled)],
  });

  const { exitCode, data } = await cli.run(
    ["video", "update", SCHEDULED.id, "--publish-at", "2026-12-31T19:00:00+07:00", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ privacy: "scheduled", scheduledAt: "2026-12-31T12:00:00Z" });
  expect(bodyOf(writesOf(fake.requests)[0])).toMatchObject({
    snippet: { title: "Chapter 2", description: "The second chapter." },
    status: { privacyStatus: "private", publishAt: "2026-12-31T19:00:00+07:00" },
  });
});

test("video update --publish-at schedules a private Video that has never been published", async () => {
  const fake = await editing({
    reads: [videoList(PRIVATE), videoList(PRIVATE)],
    put: [updatedVideo({ ...PRIVATE, publishAt: "2026-12-31T12:00:00Z" })],
  });

  const { exitCode, data } = await cli.run(
    ["video", "update", PRIVATE.id, "--publish-at", "2026-12-31T12:00:00Z", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ privacy: "scheduled", scheduledAt: "2026-12-31T12:00:00Z" });
});

test("video update --unschedule drops a Scheduled Video's publish time and keeps it private", async () => {
  const { publishAt: _publishAt, ...unscheduled } = SCHEDULED;
  const fake = await editing({
    reads: [videoList(SCHEDULED), videoList(SCHEDULED)],
    put: [updatedVideo(unscheduled)],
  });

  const { exitCode, data } = await cli.run(
    ["video", "update", SCHEDULED.id, "--unschedule", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ privacy: "private", publishedAt: "2026-11-25T08:00:00Z" });
  const sent = bodyOf(writesOf(fake.requests)[0]);
  expect(sent).toMatchObject({
    snippet: { title: "Chapter 2", tags: ["audiobook", "chapter"] },
    status: { privacyStatus: "private" },
  });
  expect(sent).not.toHaveProperty("status.publishAt");
});

test("video update --privacy public on a Scheduled Video publishes it now and drops the schedule", async () => {
  const { publishAt: _publishAt, ...unscheduled } = SCHEDULED;
  const fake = await editing({
    reads: [videoList(SCHEDULED), videoList(SCHEDULED)],
    put: [updatedVideo({ ...unscheduled, privacy: "public" })],
  });

  const { exitCode } = await cli.run(
    ["video", "update", SCHEDULED.id, "--privacy", "public", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  const sent = bodyOf(writesOf(fake.requests)[0]);
  expect(sent).toMatchObject({ status: { privacyStatus: "public" } });
  expect(sent).not.toHaveProperty("status.publishAt");
});

test.each(["public", "unlisted"] as const)(
  "video update --publish-at on a %s Video fails YOUTUBE_SCHEDULE_INVALID before writing, as it was already published",
  async (privacy) => {
    const fake = await editing({ reads: [videoList({ ...PUBLIC, privacy })] });

    const { exitCode, error } = await cli.run(
      ["video", "update", PUBLIC.id, "--publish-at", "2026-12-31T12:00:00Z", ...ACCOUNT],
      fake.options(),
    );

    expect(exitCode).toBe(2);
    expect(error?.code).toBe("YOUTUBE_SCHEDULE_INVALID");
    expect(error?.message).toContain("already published");
    expect(error?.details).toEqual({ id: PUBLIC.id, privacy });
    expect(writesOf(fake.requests)).toEqual([]);
  },
);

test("a private Video that was once published fails YOUTUBE_SCHEDULE_INVALID when YouTube answers invalidPublishAt", async () => {
  const fake = await editing({
    reads: [videoList(PRIVATE), videoList(PRIVATE)],
    put: [
      googleError({
        httpCode: 400,
        reason: "invalidPublishAt",
        message: "The request metadata specifies an invalid scheduled publishing time.",
      }),
    ],
  });

  const { exitCode, error } = await cli.run(
    ["video", "update", PRIVATE.id, "--publish-at", "2026-12-31T12:00:00Z", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("YOUTUBE_SCHEDULE_INVALID");
  expect(error?.details).toMatchObject({ httpCode: 400, reason: "invalidPublishAt" });
});

test("video update --publish-at in the past fails PUBLISH_AT_PAST without calling YouTube", async () => {
  const fake = await editing({});
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["video", "update", SCHEDULED.id, "--publish-at", "2026-11-29T02:59:59Z", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("PUBLISH_AT_PAST");
  expect(fake.requests).toHaveLength(sent);
});

test("video update --unschedule on a Video that is not scheduled fails VIDEO_NOT_SCHEDULED without writing", async () => {
  const fake = await editing({ reads: [videoList(PUBLIC)] });

  const { exitCode, error } = await cli.run(
    ["video", "update", PUBLIC.id, "--unschedule", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("VIDEO_NOT_SCHEDULED");
  expect(writesOf(fake.requests)).toEqual([]);
});

test.each([
  [["--publish-at", "2026-12-31T12:00:00Z", "--privacy", "public"]],
  [["--publish-at", "2026-12-31T12:00:00Z", "--unschedule"]],
  [["--privacy", "scheduled"]],
  [[]],
])("video update %j fails INVALID_INPUT without calling YouTube", async (flags) => {
  const fake = await editing({});
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["video", "update", SCHEDULED.id, ...flags, ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_INPUT");
  expect(fake.requests).toHaveLength(sent);
});

test("video update --made-for-kids sends YouTube's self-declared made-for-kids flag", async () => {
  const fake = await editing({
    reads: [videoList(PUBLIC), videoList(PUBLIC)],
    put: [updatedVideo({ ...PUBLIC, madeForKids: true })],
  });

  const { exitCode, data } = await cli.run(
    ["video", "update", PUBLIC.id, "--made-for-kids", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ madeForKids: true });
  expect(bodyOf(writesOf(fake.requests)[0])).toMatchObject({
    snippet: { title: "Chapter 1", description: "The first chapter." },
    status: { privacyStatus: "public", selfDeclaredMadeForKids: true },
  });
});

test("video update --description, --category and --language change those fields, --language setting the audio language too, as upload does", async () => {
  const fake = await editing({
    reads: [videoList(PUBLIC), videoList(PUBLIC)],
    put: [updatedVideo({ ...PUBLIC, description: "", categoryId: "27", defaultLanguage: "en" })],
  });

  const { exitCode } = await cli.run(
    [
      "video",
      "update",
      PUBLIC.id,
      "--description",
      "",
      "--category",
      "27",
      "--language",
      "en",
      ...ACCOUNT,
    ],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(bodyOf(writesOf(fake.requests)[0])).toMatchObject({
    snippet: {
      title: "Chapter 1",
      description: "",
      categoryId: "27",
      defaultLanguage: "en",
      defaultAudioLanguage: "en",
    },
    status: { privacyStatus: "public" },
  });
});

test("video update without --language re-sends the audio language as YouTube had it", async () => {
  const spoken = { ...PUBLIC, defaultLanguage: "vi", defaultAudioLanguage: "vi" };
  const fake = await editing({
    reads: [videoList(spoken), videoList(spoken)],
    put: [updatedVideo({ ...spoken, title: "Chương 1" })],
  });

  const { exitCode, data } = await cli.run(
    ["video", "update", PUBLIC.id, "--title", "Chương 1", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ language: "vi", audioLanguage: "vi" });
  expect(bodyOf(writesOf(fake.requests)[0])).toMatchObject({
    snippet: { title: "Chương 1", defaultLanguage: "vi", defaultAudioLanguage: "vi" },
  });
});

test("a schedule YouTube's answer leaves out fails YOUTUBE_SCHEDULE_INVALID, as the Video was published once or YouTube ignored it", async () => {
  const fake = await editing({
    reads: [videoList(PRIVATE), videoList(PRIVATE)],
    put: [updatedVideo(PRIVATE)],
  });

  const { exitCode, error } = await cli.run(
    ["video", "update", PRIVATE.id, "--publish-at", "2026-12-31T12:00:00Z", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("YOUTUBE_SCHEDULE_INVALID");
  expect(error?.message).toContain("no publish time");
  expect(error?.details).toEqual({ id: PRIVATE.id, publishAt: "2026-12-31T12:00:00Z" });
  expect(writesOf(fake.requests)).toHaveLength(1);
});

test("video update that changes no field writes nothing and returns the Video as it is", async () => {
  const fake = await editing({
    reads: [videoList(SCHEDULED), videoList(SCHEDULED), videoList(SCHEDULED)],
  });

  const dryRun = await cli.run(
    [
      "video",
      "update",
      SCHEDULED.id,
      "--title",
      "Chapter 2",
      "--publish-at",
      "2026-12-25T01:00:00+07:00",
      "--dry-run",
      ...ACCOUNT,
    ],
    fake.options(),
  );
  const run = await cli.run(
    ["video", "update", SCHEDULED.id, "--title", "Chapter 2", ...ACCOUNT],
    fake.options(),
  );

  expect(dryRun.data).toEqual({ id: SCHEDULED.id, changes: {} });
  expect(dryRun.stderr).toContain("nothing to write");
  expect(run.exitCode).toBe(0);
  expect(run.data).toMatchObject({ id: SCHEDULED.id, title: "Chapter 2", privacy: "scheduled" });
  expect(writesOf(fake.requests)).toEqual([]);
});

test("video update on an id YouTube does not know fails YOUTUBE_NOT_FOUND without writing", async () => {
  const fake = await editing({ reads: [videoList()] });

  const { exitCode, error } = await cli.run(
    ["video", "update", "vidUnknown1", "--title", "New", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("YOUTUBE_NOT_FOUND");
  expect(error?.details).toEqual({ id: "vidUnknown1" });
  expect(writesOf(fake.requests)).toEqual([]);
});

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 4, 5, 6]);
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const MAX_THUMBNAIL_BYTES = 50 * 1024 * 1024;

const imageFile = async (name: string, bytes: Uint8Array, size?: number): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "yt-thumbnail-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, name);
  await writeFile(path, bytes);
  if (size !== undefined) await truncate(path, size);
  return path;
};

const thumbnailing = (answers: readonly GoogleAnswer[]) =>
  signedIn(cli, [ALICE], { routes: { [`POST ${THUMBNAILS_SET}`]: answers } });

test.each([
  ["cover.png", PNG, "image/png"],
  ["cover.jpg", JPEG, "image/jpeg"],
  ["cover.bin", JPEG, "image/jpeg"],
])(
  "video thumbnail set posts %s as a raw body to the upload host, typed by its content",
  async (name, bytes, type) => {
    const path = await imageFile(name, bytes);
    const fake = await thumbnailing([thumbnailSet(PUBLIC.id)]);

    const { exitCode, data } = await cli.run(
      ["video", "thumbnail", "set", PUBLIC.id, path, ...ACCOUNT],
      fake.options(),
    );

    expect(exitCode).toBe(0);
    expect(data).toEqual({
      id: PUBLIC.id,
      url: `https://i.ytimg.com/vi/${PUBLIC.id}/high.jpg`,
      width: 480,
      height: 360,
    });
    const [post] = writesOf(fake.requests);
    expect(routeOf(post)).toBe(`POST ${THUMBNAILS_SET}`);
    expect(queryOf(post?.url)).toEqual({ videoId: PUBLIC.id });
    expect(post?.headers.get("content-type")).toBe(type);
    expect(post?.bytes).toEqual(bytes);
  },
);

test("video thumbnail set --dry-run names the Video and the image and sends nothing", async () => {
  const path = await imageFile("cover.png", PNG);
  const fake = await thumbnailing([]);

  const { exitCode, stdout } = await cli.run(
    ["video", "thumbnail", "set", PUBLIC.id, path, "--dry-run", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    id: PUBLIC.id,
    image: { name: "cover.png", size: PNG.length, type: "image/png" },
  });
  expect(writesOf(fake.requests)).toEqual([]);
});

test.each([
  ["an image that is neither JPEG nor PNG", "cover.gif", GIF],
  ["a PNG name on bytes that are not PNG", "cover.png", GIF],
  ["an empty file", "cover.png", new Uint8Array()],
])(
  "video thumbnail set on %s fails THUMBNAIL_INVALID without calling YouTube",
  async (_, name, bytes) => {
    const path = await imageFile(name, bytes);
    const fake = await thumbnailing([]);

    const { exitCode, error } = await cli.run(
      ["video", "thumbnail", "set", PUBLIC.id, path, ...ACCOUNT],
      fake.options(),
    );

    expect(exitCode).toBe(2);
    expect(error?.code).toBe("THUMBNAIL_INVALID");
    expect(writesOf(fake.requests)).toEqual([]);
  },
);

test("video thumbnail set on an image over 50 MB fails THUMBNAIL_INVALID without calling YouTube", async () => {
  const path = await imageFile("huge.png", PNG, MAX_THUMBNAIL_BYTES + 1);
  const fake = await thumbnailing([]);

  const { exitCode, error } = await cli.run(
    ["video", "thumbnail", "set", PUBLIC.id, path, ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("THUMBNAIL_INVALID");
  expect(error?.details).toEqual({ size: MAX_THUMBNAIL_BYTES + 1, maxSize: MAX_THUMBNAIL_BYTES });
  expect(writesOf(fake.requests)).toEqual([]);
});

test.each([
  ["forbidden", 403, "YOUTUBE_FORBIDDEN", 5],
  ["invalidImage", 400, "YOUTUBE_INVALID_VALUE", 2],
  ["videoNotFound", 404, "YOUTUBE_NOT_FOUND", 3],
])(
  "video thumbnail set that YouTube refuses with %s fails %s",
  async (reason, httpCode, code, exit) => {
    const path = await imageFile("cover.png", PNG);
    const fake = await thumbnailing([
      googleError({ httpCode, reason, message: `Google says ${reason}.` }),
    ]);

    const { exitCode, error } = await cli.run(
      ["video", "thumbnail", "set", PUBLIC.id, path, ...ACCOUNT],
      fake.options(),
    );

    expect(exitCode).toBe(exit);
    expect(error?.code).toBe(code);
    expect(error?.message).toContain(`Google says ${reason}.`);
    expect(error?.details).toMatchObject({ httpCode, reason });
  },
);

interface Deleting {
  readonly reads?: readonly GoogleAnswer[];
  readonly deletes?: readonly GoogleAnswer[];
}

const deleting = ({ reads = [], deletes = [] }: Deleting) =>
  signedIn(cli, [ALICE], {
    routes: { [`GET ${VIDEOS}`]: reads, [`DELETE ${VIDEOS}`]: deletes },
  });

test("video delete --confirm <id> deletes the Video and returns what it was", async () => {
  const fake = await deleting({ reads: [videoList(PUBLIC)], deletes: [deleted] });

  const { exitCode, data } = await cli.run(
    ["video", "delete", PUBLIC.id, "--confirm", PUBLIC.id, ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: PUBLIC.id, title: "Chapter 1", privacy: "public" });
  expect(
    writesOf(fake.requests).map(({ method, url }) => [method, url.pathname, url.search]),
  ).toEqual([["DELETE", "/youtube/v3/videos", `?id=${PUBLIC.id}`]]);
});

test.each([
  ["without --confirm", [], "CONFIRMATION_REQUIRED"],
  ["with --confirm naming another Video", ["--confirm", "vidOther001"], "CONFIRMATION_MISMATCH"],
])("video delete %s fails %s without a request", async (_, flags, code) => {
  const fake = await deleting({});
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["video", "delete", PUBLIC.id, ...flags, ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe(code);
  expect(fake.requests).toHaveLength(sent);
});

test("video delete --dry-run shows which Video would be deleted and deletes nothing", async () => {
  const fake = await deleting({ reads: [videoList(PUBLIC)] });

  const { exitCode, data, stderr } = await cli.run(
    ["video", "delete", PUBLIC.id, "--dry-run", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ delete: { id: PUBLIC.id, title: "Chapter 1", privacy: "public" } });
  expect(stderr).toContain(`--confirm ${PUBLIC.id}`);
  expect(writesOf(fake.requests)).toEqual([]);
});

test("video delete on an id YouTube does not know fails YOUTUBE_NOT_FOUND without deleting", async () => {
  const fake = await deleting({ reads: [videoList()] });

  const { exitCode, error } = await cli.run(
    ["video", "delete", "vidUnknown1", "--confirm", "vidUnknown1", ...ACCOUNT],
    fake.options(),
  );

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("YOUTUBE_NOT_FOUND");
  expect(writesOf(fake.requests)).toEqual([]);
});

test.each([
  [["update", "vidPublic01", "--title", "New"]],
  [["delete", "vidPublic01", "--confirm", "vidPublic01"]],
])("video %j needs the Channel named with --account", async (args) => {
  const fake = await editing({});

  const { exitCode, error } = await cli.run(["video", ...args], fake.options());

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("ACCOUNT_REQUIRED");
});
