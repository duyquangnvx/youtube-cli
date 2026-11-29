import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";

import { cli } from "../cli.ts";
import { googleError } from "../testing/google.ts";
import { playlistList, PLAYLISTS } from "../testing/playlists.ts";
import { ALICE, signedIn, type SignedIn } from "../testing/signed-in.ts";
import {
  answered,
  incomplete,
  resumableSession,
  sessionUrl,
  UPLOAD,
  UPLOADED_AT,
  VIDEO_ID,
} from "../testing/upload.ts";

const KIB = 1024;
const MIB = 1024 * KIB;
const GRANULE = 256 * KIB;
const CHUNK = 8 * MIB;
const DAY_MS = 24 * 60 * 60 * 1000;
const DOUBLING_WAITS = [1000, 2000, 4000, 8000, 16_000];

const videoFile = async (size = 3 * KIB): Promise<{ path: string; bytes: Uint8Array }> => {
  const folder = await mkdtemp(join(tmpdir(), "yt-video-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const bytes = Uint8Array.from({ length: size }, (_, index) => (index * 31 + 7) % 251);
  const path = join(folder, "chapter-1.mp4");
  await writeFile(path, bytes);
  return { path, bytes };
};

const uploadArgs = (path: string, ...more: string[]): string[] => [
  "video",
  "upload",
  path,
  "--title",
  "Chapter 1",
  "--no-made-for-kids",
  "--account",
  ALICE.id,
  ...more,
];

const sessionStartOf = (requests: SignedIn["requests"]) =>
  requests.find((request) => request.method === "POST" && request.url.href.startsWith(UPLOAD));

const startBodyOf = (requests: SignedIn["requests"]): unknown =>
  JSON.parse(sessionStartOf(requests)?.body ?? "");

const sessionStarts = (requests: SignedIn["requests"]): number =>
  requests.filter((request) => request.method === "POST" && request.url.href.startsWith(UPLOAD))
    .length;

test("uploading with no privacy creates a private Video and reports its id, URL and upload status", async () => {
  const session = resumableSession();
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile();

  const { exitCode, data, stderr } = await cli.run(uploadArgs(path), fake.options());

  expect(stderr).toBe("");
  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: VIDEO_ID,
    url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    title: "Chapter 1",
    privacy: "private",
    publishedAt: UPLOADED_AT,
    uploadStatus: "uploaded",
  });
  const start = sessionStartOf(fake.requests);
  expect(Object.fromEntries(start?.url.searchParams ?? [])).toEqual({
    uploadType: "resumable",
    part: "snippet,status",
  });
  expect(start?.headers.get("x-upload-content-length")).toBe(String(bytes.length));
  expect(start?.authorization).toBe(`Bearer ${fake.accessTokenOf(ALICE)}`);
  expect(startBodyOf(fake.requests)).toEqual({
    snippet: { title: "Chapter 1" },
    status: { privacyStatus: "private", selfDeclaredMadeForKids: false },
  });
  expect(session.received()).toEqual(bytes);
});

test("uploading an unlisted Video reports its privacy with YouTube's publish time, as video get does", async () => {
  const fake = await signedIn(cli, [ALICE], { routes: resumableSession().answers });
  const { path } = await videoFile();

  const { exitCode, data } = await cli.run(
    uploadArgs(path, "--privacy", "unlisted"),
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: VIDEO_ID,
    url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    title: "Chapter 1",
    privacy: "unlisted",
    publishedAt: UPLOADED_AT,
    uploadStatus: "uploaded",
  });
});

test("a chunk whose connection drops resumes from the Range a 308 answers, and every byte arrives once", async () => {
  const session = resumableSession({
    troubles: [{ chunk: 1, keep: GRANULE + 5, answer: "drop" }],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile(CHUNK + 3 * GRANULE + 17);
  const total = bytes.length;

  const { exitCode, data } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: VIDEO_ID });
  expect(session.received()).toEqual(bytes);
  expect(session.ranges()).toEqual([
    `bytes 0-${CHUNK - 1}/${total}`,
    `bytes ${CHUNK}-${total - 1}/${total}`,
    `bytes */${total}`,
    `bytes ${CHUNK + GRANULE + 5}-${total - 1}/${total}`,
  ]);
  expect(session.puts().every((put) => put.url.href === sessionUrl(1))).toBe(true);
});

test("a 5xx on a chunk asks the session what it holds and resumes from there", async () => {
  const session = resumableSession({
    troubles: [
      {
        chunk: 0,
        keep: GRANULE,
        answer: answered(
          googleError({ httpCode: 500, reason: "backendError", message: "Backend Error" }),
        ),
      },
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile(2 * GRANULE);
  const total = bytes.length;

  const { exitCode } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(0);
  expect(session.received()).toEqual(bytes);
  expect(session.ranges()).toEqual([
    `bytes 0-${total - 1}/${total}`,
    `bytes */${total}`,
    `bytes ${GRANULE}-${total - 1}/${total}`,
  ]);
});

test("a connection that keeps dropping before the last range waits 1, 2, 4, 8 and 16 s, then fails UNAVAILABLE", async () => {
  const session = resumableSession({
    troubles: [{ chunk: 0, keep: 0, answer: "drop" }],
    queries: "drop",
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile(CHUNK + GRANULE);
  const slept = fake.sleeps.length;

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(4);
  expect(error?.code).toBe("UNAVAILABLE");
  expect(session.ranges()).toEqual([
    `bytes 0-${CHUNK - 1}/${bytes.length}`,
    ...Array.from({ length: 5 }, () => `bytes */${bytes.length}`),
  ]);
  expect(fake.sleeps.slice(slept)).toEqual(DOUBLING_WAITS);
});

test("when the answer to the last range is lost and every status query too, the call fails UPLOAD_UNCONFIRMED, as the Video may exist", async () => {
  const session = resumableSession({
    troubles: [{ chunk: 0, keep: 3 * KIB, answer: "drop" }],
    queries: "drop",
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("UPLOAD_UNCONFIRMED");
  expect(error?.retryable).toBe(false);
  expect(error?.hint).toContain("yt video list --privacy private");
  expect(error?.hint).toContain('"Chapter 1"');
});

test.each([
  ["--privacy unlisted", ["--privacy", "unlisted"], "unlisted"],
  ["--publish-at", ["--publish-at", "2026-12-01T19:00:00+07:00"], "scheduled"],
])(
  "UPLOAD_UNCONFIRMED after %s names the video list that would show the Video",
  async (_label, flags, listed) => {
    const session = resumableSession({
      troubles: [{ chunk: 0, keep: 3 * KIB, answer: "drop" }],
      queries: "drop",
    });
    const fake = await signedIn(cli, [ALICE], { routes: session.answers });
    const { path } = await videoFile();

    const { error } = await cli.run(uploadArgs(path, ...flags), fake.options());

    expect(error?.code).toBe("UPLOAD_UNCONFIRMED");
    expect(error?.hint).toContain(`yt video list --privacy ${listed},`);
  },
);

test("a 404 after the answer to the last range was lost fails UPLOAD_UNCONFIRMED rather than starting a new session", async () => {
  const session = resumableSession({
    troubles: [{ chunk: 0, keep: 3 * KIB, answer: "drop" }],
    queries: answered(googleError({ httpCode: 404, reason: "notFound", message: "Not Found" })),
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("UPLOAD_UNCONFIRMED");
  expect(sessionStarts(fake.requests)).toBe(1);
});

test("a session start whose Location is not on Google's upload host fails YOUTUBE_INVALID and sends nothing there", async () => {
  const session = resumableSession({
    startAnswer: [
      { headers: { location: "https://upload.example.com/upload/youtube/v3/videos?id=1" } },
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_INVALID");
  expect(error?.message).toContain("upload.example.com");
  expect(fake.requests.some((request) => request.url.host === "upload.example.com")).toBe(false);
});

test("a 308 whose Retry-After does not parse goes on without waiting", async () => {
  const session = resumableSession({
    troubles: [{ chunk: 0, keep: CHUNK, answer: incomplete({ "retry-after": "soon" }) }],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile(CHUNK + GRANULE);
  const slept = fake.sleeps.length;

  const { exitCode } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(0);
  expect(fake.sleeps.slice(slept)).toEqual([]);
  expect(session.received()).toEqual(bytes);
});

test("a 308 without progress whose Retry-After does not parse waits the back-off", async () => {
  const session = resumableSession({
    troubles: [{ chunk: 0, keep: 0, answer: incomplete({ "retry-after": "soon" }) }],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();
  const slept = fake.sleeps.length;

  const { exitCode } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(0);
  expect(fake.sleeps.slice(slept)).toEqual([1000]);
});

test("a 308 to a Data API write still fails as YouTube's refusal", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${PLAYLISTS}`]: [
        playlistList([{ id: "PLbook", title: "Book one", privacy: "unlisted" }]),
      ],
      [`DELETE ${PLAYLISTS}`]: [{ httpCode: 308 }],
    },
  });

  const { exitCode, error } = await cli.run(
    ["playlist", "delete", "PLbook", "--account", ALICE.id, "--confirm", "PLbook"],
    fake.options(),
  );

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_REFUSED");
  expect(error?.details).toMatchObject({ httpCode: 308 });
});

test("a session YouTube forgot (404) starts a new session from the first byte", async () => {
  const session = resumableSession({
    troubles: [
      {
        chunk: 0,
        keep: 0,
        answer: answered(googleError({ httpCode: 404, reason: "notFound", message: "Not Found" })),
      },
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile();

  const { exitCode, data } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: VIDEO_ID });
  expect(sessionStarts(fake.requests)).toBe(2);
  expect(session.puts().map((put) => put.url.href)).toEqual([sessionUrl(1), sessionUrl(2)]);
  expect(session.received()).toEqual(bytes);
});

test("a second forgotten session fails with YouTube's refusal rather than starting a third", async () => {
  const forgotten = answered(
    googleError({ httpCode: 404, reason: "notFound", message: "Not Found" }),
  );
  const session = resumableSession({
    troubles: [
      { chunk: 0, keep: 0, answer: forgotten },
      { chunk: 1, keep: 0, answer: forgotten },
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("YOUTUBE_NOT_FOUND");
  expect(sessionStarts(fake.requests)).toBe(2);
});

test("a 308 with Retry-After waits that long before the next chunk", async () => {
  const session = resumableSession({
    troubles: [{ chunk: 0, keep: CHUNK, answer: incomplete({ "retry-after": "7" }) }],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile(CHUNK + GRANULE);
  const slept = fake.sleeps.length;

  const { exitCode } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(0);
  expect(fake.sleeps.slice(slept)).toEqual([7000]);
  expect(session.received()).toEqual(bytes);
});

test("a 429 with Retry-After on a chunk waits until then before asking what the session holds", async () => {
  const retryAt = "Sun, 29 Nov 2026 03:10:00 GMT";
  const session = resumableSession({
    troubles: [
      {
        chunk: 0,
        keep: 0,
        answer: answered({ httpCode: 429, headers: { "retry-after": retryAt } }),
      },
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path, bytes } = await videoFile();
  const options = fake.options();
  const slept = fake.sleeps.length;
  const before = options.clock.now();

  const { exitCode } = await cli.run(uploadArgs(path), options);

  expect(exitCode).toBe(0);
  expect(fake.sleeps.slice(slept)).toEqual([Date.parse(retryAt) - before]);
  expect(session.received()).toEqual(bytes);
});

test("a session that keeps answering 308 without taking bytes fails UPLOAD_STALLED after its resumes", async () => {
  const session = resumableSession({
    troubles: Array.from({ length: 10 }, (_, chunk) => ({ chunk, keep: 0, answer: incomplete() })),
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();
  const slept = fake.sleeps.length;

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(4);
  expect(error?.code).toBe("UPLOAD_STALLED");
  expect(fake.sleeps.slice(slept)).toEqual(DOUBLING_WAITS);
});

test("a session start without a Location fails YOUTUBE_INVALID before any byte is sent", async () => {
  const session = resumableSession({ startAnswer: [{ headers: {} }] });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_INVALID");
  expect(error?.message).toContain("Location");
  expect(session.puts()).toHaveLength(0);
});

test("a 308 whose Range is not bytes=0-<last> fails YOUTUBE_INVALID", async () => {
  const session = resumableSession({
    troubles: [
      { chunk: 0, keep: 0, answer: answered({ httpCode: 308, headers: { range: "bytes 0-5" } }) },
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_INVALID");
  expect(error?.message).toContain("bytes 0-5");
});

test("a Channel past its daily upload limit fails UPLOAD_LIMIT_REACHED with retryAt 24 hours on", async () => {
  const session = resumableSession({
    startAnswer: [
      googleError({
        httpCode: 400,
        reason: "uploadLimitExceeded",
        message: "The user has exceeded the number of videos they may upload.",
      }),
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();
  const options = fake.options();
  const now = options.clock.now();

  const { exitCode, error } = await cli.run(uploadArgs(path), options);

  expect(exitCode).toBe(4);
  expect(error?.code).toBe("UPLOAD_LIMIT_REACHED");
  expect(error?.details).toMatchObject({
    reason: "uploadLimitExceeded",
    retryAt: new Date(now + DAY_MS).toISOString(),
  });
  expect(session.puts()).toHaveLength(0);
});

test("an empty file fails VIDEO_FILE_EMPTY before any upload session starts", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const { path } = await videoFile(0);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("VIDEO_FILE_EMPTY");
  expect(fake.requests).toHaveLength(sent);
});

test("uploading without a made-for-kids declaration fails INVALID_INPUT before any upload session starts", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const { path } = await videoFile();
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["video", "upload", path, "--title", "Chapter 1", "--account", ALICE.id],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_INPUT");
  expect(error?.message).toContain("--made-for-kids");
  expect(fake.requests).toHaveLength(sent);
});

test("a --publish-at that is not in the future fails PUBLISH_AT_PAST before any upload session starts", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const { path } = await videoFile();
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    uploadArgs(path, "--publish-at", "2026-11-29T09:59:00+07:00"),
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("PUBLISH_AT_PAST");
  expect(fake.requests).toHaveLength(sent);
});

test("a malformed --publish-at fails INVALID_INPUT before any upload session starts", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const { path } = await videoFile();
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    uploadArgs(path, "--publish-at", "next friday"),
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_INPUT");
  expect(error?.message).toContain("--publish-at");
  expect(fake.requests).toHaveLength(sent);
});

test("--publish-at creates a Scheduled Video, reported as video get reports one", async () => {
  const fake = await signedIn(cli, [ALICE], { routes: resumableSession().answers });
  const { path } = await videoFile();

  const { exitCode, data } = await cli.run(
    uploadArgs(path, "--publish-at", "2026-12-01T19:00:00+07:00"),
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    id: VIDEO_ID,
    url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
    title: "Chapter 1",
    privacy: "scheduled",
    scheduledAt: "2026-12-01T19:00:00+07:00",
    uploadStatus: "uploaded",
  });
  expect(startBodyOf(fake.requests)).toMatchObject({
    status: { privacyStatus: "private", publishAt: "2026-12-01T19:00:00+07:00" },
  });
});

test("--publish-at with a privacy other than private fails INVALID_INPUT", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const { path } = await videoFile();
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    uploadArgs(path, "--publish-at", "2026-12-01T19:00:00+07:00", "--privacy", "public"),
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_INPUT");
  expect(fake.requests).toHaveLength(sent);
});

test("metadata given as flags and as JSON through --input sends the same request", async () => {
  const metadata = {
    title: "Chapter 2",
    description: "The second chapter.",
    tags: ["audiobook", "chapter 2"],
    category: "22",
    language: "vi",
    privacy: "unlisted",
    madeForKids: false,
  };
  const { path } = await videoFile();
  const byFlags = await signedIn(cli, [ALICE], { routes: resumableSession().answers });
  const byInput = await signedIn(cli, [ALICE], { routes: resumableSession().answers });

  const flags = await cli.run(
    [
      "video",
      "upload",
      path,
      "--title",
      "Chapter 2",
      "--description",
      "The second chapter.",
      "--tags",
      "audiobook",
      "--tags",
      "chapter 2",
      "--category",
      "22",
      "--language",
      "vi",
      "--privacy",
      "unlisted",
      "--no-made-for-kids",
      "--account",
      ALICE.id,
    ],
    byFlags.options(),
  );
  const json = await cli.run(
    ["video", "upload", path, "--input", JSON.stringify(metadata), "--account", ALICE.id],
    byInput.options(),
  );

  expect([flags.exitCode, json.exitCode]).toEqual([0, 0]);
  expect(startBodyOf(byInput.requests)).toEqual(startBodyOf(byFlags.requests));
  expect(startBodyOf(byFlags.requests)).toEqual({
    snippet: {
      title: "Chapter 2",
      description: "The second chapter.",
      tags: ["audiobook", "chapter 2"],
      categoryId: "22",
      defaultLanguage: "vi",
      defaultAudioLanguage: "vi",
    },
    status: { privacyStatus: "unlisted", selfDeclaredMadeForKids: false },
  });
});

test("--dry-run shows the Video that would be created and sends nothing", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const { path, bytes } = await videoFile();
  const sent = fake.requests.length;

  const { exitCode, stdout, dryRun } = await cli.run(uploadArgs(path, "--dry-run"), fake.options());

  expect(exitCode).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    file: { name: "chapter-1.mp4", size: bytes.length, type: "video/mp4" },
    video: { title: "Chapter 1", privacy: "private", madeForKids: false },
  });
  expect(dryRun?.command).toContain("yt video upload");
  expect(fake.requests).toHaveLength(sent);
});

test("a file that does not exist fails FILE_NOT_FOUND before any upload session starts", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    uploadArgs(join(tmpdir(), "no-such-video.mp4")),
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("FILE_NOT_FOUND");
  expect(fake.requests).toHaveLength(sent);
});

test("YouTube refusing the upload session fails with the code of Google's reason", async () => {
  const session = resumableSession({
    startAnswer: [
      googleError({
        httpCode: 400,
        reason: "invalidTitle",
        message: "The request metadata specifies an invalid video title.",
      }),
    ],
  });
  const fake = await signedIn(cli, [ALICE], { routes: session.answers });
  const { path } = await videoFile();

  const { exitCode, error } = await cli.run(uploadArgs(path), fake.options());

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("YOUTUBE_INVALID_VALUE");
  expect(error?.message).toContain("POST /upload/videos");
  expect(session.puts()).toHaveLength(0);
});

test("uploading without --account fails ACCOUNT_REQUIRED even with one Channel signed in", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const { path } = await videoFile();
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["video", "upload", path, "--title", "Chapter 1", "--no-made-for-kids"],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("ACCOUNT_REQUIRED");
  expect(fake.requests).toHaveLength(sent);
});

test("on a terminal video upload prints the Video's title, privacy, URL and upload status", async () => {
  const fake = await signedIn(cli, [ALICE], { routes: resumableSession().answers });
  const { path } = await videoFile();

  const { exitCode, stdout } = await cli.run(uploadArgs(path), {
    ...fake.options(),
    isTTY: true,
  });

  expect(exitCode).toBe(0);
  expect(stdout.trimEnd()).toBe(
    `Chapter 1 (private)\nhttps://www.youtube.com/watch?v=${VIDEO_ID}\nupload status: uploaded`,
  );
});
