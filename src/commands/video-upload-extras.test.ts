import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, onTestFinished, test } from "vitest";
import { z } from "zod";

import { cli } from "../cli.ts";
import {
  CHANNELS,
  channelList,
  googleError,
  startGoogle,
  type GoogleAnswer,
  type GoogleRequest,
} from "../testing/google.ts";
import {
  PLAYLIST_ITEMS,
  playlistItemAnswer,
  playlistList,
  PLAYLISTS,
} from "../testing/playlists.ts";
import { bodyOf, queryOf, routeOf } from "../testing/requests.ts";
import { ALICE, BOB, signedIn } from "../testing/signed-in.ts";
import { resumableSession, UPLOAD, UPLOADED_AT, VIDEO_ID } from "../testing/upload.ts";
import { thumbnailSet, THUMBNAILS_SET } from "../testing/video-edit.ts";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
const PLAYLIST = "PLbook";
const ITEM = "UEitem1";
const VIDEO_BYTES = 3 * 1024;

const fileIn = async (name: string, bytes: Uint8Array): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "yt-upload-extras-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const path = join(folder, name);
  await writeFile(path, bytes);
  return path;
};

const videoFile = (): Promise<string> =>
  fileIn(
    "chapter-1.mp4",
    Uint8Array.from({ length: VIDEO_BYTES }, (_, index) => index % 251),
  );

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

const UPLOADED = {
  id: VIDEO_ID,
  url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
  title: "Chapter 1",
  privacy: "private",
  publishedAt: UPLOADED_AT,
  uploadStatus: "uploaded",
};

const ADDED_ITEM = {
  id: ITEM,
  playlistId: PLAYLIST,
  position: 0,
  videoId: VIDEO_ID,
  title: "Chapter 1",
};

const THUMBNAIL = { url: `https://i.ytimg.com/vi/${VIDEO_ID}/high.jpg`, width: 480, height: 360 };

interface Extras {
  readonly thumbnails?: readonly GoogleAnswer[];
  readonly lookups?: readonly GoogleAnswer[];
  readonly inserts?: readonly GoogleAnswer[];
  readonly videoId?: string;
}

const uploading = ({
  thumbnails = [thumbnailSet(VIDEO_ID)],
  lookups = [playlistList([{ id: PLAYLIST, title: "Book one" }])],
  inserts = [playlistItemAnswer({ ...ADDED_ITEM })],
  videoId,
}: Extras = {}) => {
  const session = resumableSession(videoId === undefined ? {} : { videoId });
  return signedIn(cli, [ALICE], {
    routes: {
      ...session.answers,
      [`POST ${THUMBNAILS_SET}`]: thumbnails,
      [`GET ${PLAYLISTS}`]: lookups,
      [`POST ${PLAYLIST_ITEMS}`]: inserts,
    },
  });
};

const isUpload = (request: GoogleRequest): boolean => request.url.href.startsWith(UPLOAD);

const callsOf = (requests: readonly GoogleRequest[]): readonly string[] =>
  requests
    .filter((request) => request.url.hostname === "www.googleapis.com")
    .map((request) => (isUpload(request) ? `${request.method} upload` : routeOf(request)))
    .filter((call, index, calls) => call !== calls[index - 1]);

test("uploading with --thumbnail and --playlist sets the thumbnail and adds the Video to the Playlist after the Video is created", async () => {
  const fake = await uploading();
  const video = await videoFile();
  const image = await fileIn("cover.png", PNG);
  const sent = fake.requests.length;

  const { exitCode, data } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST),
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({ ...UPLOADED, thumbnail: THUMBNAIL, playlistItem: ADDED_ITEM });
  expect(callsOf(fake.requests.slice(sent))).toEqual([
    `GET ${PLAYLISTS}`,
    "POST upload",
    "PUT upload",
    `POST ${THUMBNAILS_SET}`,
    `POST ${PLAYLIST_ITEMS}`,
  ]);
  const thumbnailPost = fake.requests.find(
    (request) => routeOf(request) === `POST ${THUMBNAILS_SET}`,
  );
  expect(queryOf(thumbnailPost?.url)).toEqual({ videoId: VIDEO_ID });
  expect(thumbnailPost?.bytes).toEqual(PNG);
  const insert = fake.requests.find((request) => routeOf(request) === `POST ${PLAYLIST_ITEMS}`);
  expect(bodyOf(insert)).toEqual({
    snippet: { playlistId: PLAYLIST, resourceId: { kind: "youtube#video", videoId: VIDEO_ID } },
  });
});

const forbidden = (reason: string, message: string): GoogleAnswer =>
  googleError({ httpCode: 403, reason, message });

const UNVERIFIED =
  "The authenticated user doesn't have permissions to upload and set custom video thumbnails.";

const callsTo = (requests: readonly GoogleRequest[], route: string): number =>
  requests.filter((request) => routeOf(request) === route).length;

test("a thumbnail YouTube refuses after the Video exists fails UPLOAD_UNFINISHED with the Video and the thumbnail step to finish, single-quoting the image path for the shell, and still adds the Video to the Playlist", async () => {
  const fake = await uploading({ thumbnails: [forbidden("forbidden", UNVERIFIED)] });
  const video = await videoFile();
  const image = await fileIn("chapter 1's cover.png", PNG);

  const { exitCode, error, stdout } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST),
    fake.options(),
  );

  expect(exitCode).toBe(1);
  expect(stdout).toBe("");
  expect(error?.code).toBe("UPLOAD_UNFINISHED");
  expect(error?.message).toContain(`Video ${VIDEO_ID} was uploaded`);
  expect(error?.message).toContain(UNVERIFIED);
  expect(error?.hint).toContain("Do not re-run the upload");
  expect(error?.details).toMatchObject({
    video: UPLOADED,
    failed: [
      {
        step: "thumbnail",
        code: "YOUTUBE_FORBIDDEN",
        finish: `yt video thumbnail set --id ${VIDEO_ID} --image '${image.replace("1's", String.raw`1'\''s`)}' --account ${ALICE.id}`,
      },
    ],
  });
  expect(callsTo(fake.requests, `POST ${PLAYLIST_ITEMS}`)).toBe(1);
});

test("a Playlist item insert YouTube refuses after the Video exists fails UPLOAD_UNFINISHED with the Video and the playlist step", async () => {
  const full = "The playlist contains the maximum number of items allowed.";
  const fake = await uploading({
    inserts: [forbidden("playlistContainsMaximumNumberOfVideos", full)],
  });
  const video = await videoFile();
  const image = await fileIn("cover.png", PNG);

  const { exitCode, error } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST),
    fake.options(),
  );

  const finish = `yt playlist item add --playlist ${PLAYLIST} --video ${VIDEO_ID} --account ${ALICE.id}`;
  expect(exitCode).toBe(1);
  expect(error?.code).toBe("UPLOAD_UNFINISHED");
  expect(error?.message).toContain(full);
  expect(error?.hint).toContain(finish);
  expect(error?.details).toMatchObject({
    video: UPLOADED,
    failed: [
      {
        step: "playlist",
        code: "YOUTUBE_FORBIDDEN",
        finish,
      },
    ],
  });
  expect(callsTo(fake.requests, `POST ${THUMBNAILS_SET}`)).toBe(1);
});

test("when both steps fail, UPLOAD_UNFINISHED names both, thumbnail first", async () => {
  const fake = await uploading({
    thumbnails: [forbidden("forbidden", UNVERIFIED)],
    inserts: [googleError({ httpCode: 503, reason: "backendError", message: "Try later." })],
  });
  const video = await videoFile();
  const image = await fileIn("cover.png", PNG);

  const { exitCode, error } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST),
    fake.options(),
  );

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("UPLOAD_UNFINISHED");
  expect(error?.details).toMatchObject({
    video: { id: VIDEO_ID },
    failed: [
      { step: "thumbnail", code: "YOUTUBE_FORBIDDEN" },
      { step: "playlist", code: "UNAVAILABLE" },
    ],
  });
});

test("an image that is not a JPEG or PNG fails THUMBNAIL_INVALID before any upload session starts", async () => {
  const fake = await uploading();
  const video = await videoFile();
  const image = await fileIn("cover.gif", GIF);

  const { exitCode, error } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST),
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("THUMBNAIL_INVALID");
  expect(fake.requests.filter(isUpload)).toEqual([]);
});

test("a --thumbnail path that does not exist fails FILE_NOT_FOUND before any upload session starts", async () => {
  const fake = await uploading();
  const video = await videoFile();

  const { exitCode, error } = await cli.run(
    uploadArgs(video, "--thumbnail", join(tmpdir(), "no-such-cover.png")),
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("FILE_NOT_FOUND");
  expect(fake.requests.filter(isUpload)).toEqual([]);
});

test("a --playlist of another Channel fails PLAYLIST_NOT_FOUND before any upload session starts", async () => {
  const fake = await uploading({
    lookups: [playlistList([{ id: PLAYLIST, channelId: BOB.id }])],
  });
  const video = await videoFile();

  const { exitCode, error } = await cli.run(
    uploadArgs(video, "--playlist", PLAYLIST),
    fake.options(),
  );

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("PLAYLIST_NOT_FOUND");
  expect(error?.hint).toContain("re-run the same call in a few seconds");
  expect(fake.requests.filter(isUpload)).toEqual([]);
});

test("--dry-run with --thumbnail and --playlist shows the image and the Playlist, and writes nothing", async () => {
  const fake = await uploading();
  const video = await videoFile();
  const image = await fileIn("cover.png", PNG);

  const { exitCode, stdout } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST, "--dry-run"),
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(JSON.parse(stdout)).toEqual({
    file: { name: "chapter-1.mp4", size: VIDEO_BYTES, type: "video/mp4" },
    video: { title: "Chapter 1", privacy: "private", madeForKids: false },
    thumbnail: { path: image, image: { name: "cover.png", size: PNG.length, type: "image/png" } },
    playlist: {
      id: PLAYLIST,
      title: "Book one",
      description: "",
      privacy: "private",
      itemCount: 0,
    },
  });
  expect(fake.requests.filter(isUpload)).toEqual([]);
  expect(callsTo(fake.requests, `POST ${THUMBNAILS_SET}`)).toBe(0);
  expect(callsTo(fake.requests, `POST ${PLAYLIST_ITEMS}`)).toBe(0);
});

test("on a terminal an upload with --thumbnail and --playlist also prints the thumbnail and the Playlist position", async () => {
  const fake = await uploading();
  const video = await videoFile();
  const image = await fileIn("cover.png", PNG);

  const { exitCode, stdout } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST),
    { ...fake.options(), isTTY: true },
  );

  expect(exitCode).toBe(0);
  expect(stdout.trimEnd()).toBe(
    [
      "Chapter 1 (private)",
      `https://www.youtube.com/watch?v=${VIDEO_ID}`,
      "upload status: uploaded",
      `thumbnail: ${THUMBNAIL.url}`,
      `in Playlist ${PLAYLIST} at position 0`,
    ].join("\n"),
  );
});

const Unfinished = z.object({
  failed: z.array(
    z.object({
      step: z.enum(["thumbnail", "playlist"]),
      code: z.string(),
      finish: z.string(),
      hint: z.string().optional(),
      details: z.json().optional(),
    }),
  ),
});

const finishesOf = (details: unknown): readonly string[] =>
  Unfinished.parse(details).failed.map(({ finish }) => finish);

const DASHED_ID = "-abcdefghij";

const argvOf = (line: string): readonly string[] =>
  (line.match(/'[^']*'|\S+/g) ?? [])
    .slice(1)
    .map((word) => (word.startsWith("'") ? word.slice(1, -1) : word));

test("finish lines name every value by its flag, so a Video id that starts with - parses back as the same call", async () => {
  const fake = await uploading({
    videoId: DASHED_ID,
    thumbnails: [forbidden("forbidden", UNVERIFIED)],
    inserts: [forbidden("playlistContainsMaximumNumberOfVideos", "Full.")],
    lookups: [
      playlistList([{ id: PLAYLIST, title: "Book one" }]),
      playlistList([{ id: PLAYLIST, title: "Book one" }]),
    ],
  });
  const video = await videoFile();
  const image = await fileIn("cover 1.png", PNG);

  const { exitCode, error } = await cli.run(
    uploadArgs(video, "--thumbnail", image, "--playlist", PLAYLIST),
    fake.options(),
  );

  expect(exitCode).toBe(1);
  const [thumbnailLine = "", playlistLine = ""] = finishesOf(error?.details);
  expect(thumbnailLine).toBe(
    `yt video thumbnail set --id ${DASHED_ID} --image '${image}' --account ${ALICE.id}`,
  );
  expect(playlistLine).toBe(
    `yt playlist item add --playlist ${PLAYLIST} --video ${DASHED_ID} --account ${ALICE.id}`,
  );
  const thumbnailRun = await cli.run([...argvOf(thumbnailLine), "--dry-run"], fake.options());
  expect(thumbnailRun.exitCode).toBe(0);
  expect(JSON.parse(thumbnailRun.stdout)).toMatchObject({ id: DASHED_ID });
  const playlistRun = await cli.run([...argvOf(playlistLine), "--dry-run"], fake.options());
  expect(playlistRun.exitCode).toBe(0);
  expect(JSON.parse(playlistRun.stdout)).toMatchObject({
    playlist: { id: PLAYLIST },
    videoId: DASHED_ID,
  });
});

test("with YT_TOKEN set, finish lines leave --account out, as the token names the Channel", async () => {
  const session = resumableSession();
  const google = await startGoogle({
    ...session.answers,
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
    [`POST ${THUMBNAILS_SET}`]: [forbidden("forbidden", UNVERIFIED)],
  });
  onTestFinished(google.dispose);
  const video = await videoFile();
  const image = await fileIn("cover 1.png", PNG);

  const { exitCode, error } = await cli.run(
    ["video", "upload", video, "--title", "Chapter 1", "--no-made-for-kids", "--thumbnail", image],
    google.options({ YT_TOKEN: "ya29.from-env" }),
  );

  expect(exitCode).toBe(1);
  expect(finishesOf(error?.details)).toEqual([
    `yt video thumbnail set --id ${VIDEO_ID} --image '${image}'`,
  ]);
  expect(error?.hint).not.toContain("--account");
});

test("a failed step keeps its own error's details, such as QUOTA_EXCEEDED's retryAt, with a hint that points at finish rather than the upload", async () => {
  const fake = await uploading({
    inserts: [googleError({ httpCode: 403, reason: "quotaExceeded", message: "Quota spent." })],
  });
  const video = await videoFile();

  const { exitCode, error } = await cli.run(
    uploadArgs(video, "--playlist", PLAYLIST),
    fake.options(),
  );

  expect(exitCode).toBe(1);
  const [failed] = Unfinished.parse(error?.details).failed;
  expect(failed?.code).toBe("QUOTA_EXCEEDED");
  const finish = `yt playlist item add --playlist ${PLAYLIST} --video ${VIDEO_ID} --account ${ALICE.id}`;
  expect(failed?.finish).toBe(finish);
  expect(failed?.hint).toMatch(/^Once .*, run finish, never the upload: /);
  expect(failed?.hint).toContain(finish);
  expect(failed?.hint).not.toMatch(/same call/i);
  expect(failed?.details).toMatchObject({ reason: "quotaExceeded" });
  expect(z.object({ retryAt: z.string() }).safeParse(failed?.details).success).toBe(true);
});
