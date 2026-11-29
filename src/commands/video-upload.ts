import { CliError, defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "../auth.ts";
import { PlaylistId, PlaylistItem, playlists, type CountedPlaylist } from "../playlists.ts";
import { shellLine } from "../shell-line.ts";
import { Thumbnail, thumbnails } from "../thumbnails.ts";
import { upload, UploadedVideo } from "../upload.ts";
import {
  PUBLISH_AT_STAYS_PRIVATE,
  publishAtStaysPrivate,
  publishTime,
  VideoMetadata,
  type VideoId,
} from "../videos.ts";

const Input = z
  .object({
    file: z.string().min(1).describe("Path to the video file to upload"),
    ...VideoMetadata.shape,
    thumbnail: z
      .string()
      .min(1)
      .optional()
      .describe("Path to a JPEG or PNG image of at most 50 MB to set as the Video's thumbnail"),
    playlist: PlaylistId.optional().describe(
      "A Playlist id, PL…, from yt playlist list, to add the new Video to",
    ),
  })
  .refine(publishAtStaysPrivate, PUBLISH_AT_STAYS_PRIVATE);

const FinishedSteps = z.object({
  thumbnail: Thumbnail.omit({ id: true }).optional().describe("The thumbnail set from --thumbnail"),
  playlistItem: PlaylistItem.optional().describe(
    "The Playlist item that holds the Video in the --playlist Playlist",
  ),
});
type FinishedSteps = z.infer<typeof FinishedSteps>;

const [UploadedPublished, UploadedScheduled] = UploadedVideo.options;

const Output = z.discriminatedUnion("privacy", [
  UploadedPublished.extend(FinishedSteps.shape),
  UploadedScheduled.extend(FinishedSteps.shape),
]);
type Output = z.infer<typeof Output>;

interface UploadPlan {
  readonly file: File;
  readonly video: VideoMetadata;
  readonly thumbnail?: { readonly path: string; readonly image: File };
  readonly playlist?: CountedPlaylist;
}

type StepName = Exclude<keyof UploadPlan, "file" | "video">;

interface StepFailure {
  readonly step: StepName;
  readonly error: CliError;
  readonly doing: string;
  readonly finish: string;
}

type StepOutcome =
  | { readonly kind: "done"; readonly finished: FinishedSteps }
  | { readonly kind: "failed"; readonly failure: StepFailure };

interface StepsSplit {
  readonly failures: readonly StepFailure[];
  readonly finished: FinishedSteps;
}

const tryStep = async (
  run: () => Promise<FinishedSteps>,
  failure: Omit<StepFailure, "error">,
): Promise<StepOutcome> => {
  try {
    return { kind: "done", finished: await run() };
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return { kind: "failed", failure: { ...failure, error } };
  }
};

const RetryAt = z.object({ retryAt: z.string() });

const finishHint = ({ error, finish }: StepFailure): string => {
  const retryAt = RetryAt.safeParse(error.details).data?.retryAt;
  const when =
    retryAt === undefined
      ? "the cause its code and message name is fixed"
      : `details.retryAt (${retryAt}) has passed`;
  return `Once ${when}, run finish, never the upload: ${finish}`;
};

const reportOf = (failure: StepFailure) => ({
  step: failure.step,
  code: failure.error.code,
  message: failure.error.message,
  hint: finishHint(failure),
  ...(failure.error.details === undefined ? {} : { details: failure.error.details }),
  finish: failure.finish,
});

export const videoUpload = defineCommand({
  description:
    "Upload a video file as a new Video on the Channel, private unless --privacy says otherwise, or scheduled with --publish-at; --thumbnail and --playlist finish it once it exists.",
  input: Input,
  output: Output,
  positionals: ["file"],
  effect: "write",
  uses: { upload, publishTime, thumbnails, playlists, auth },
  errors: {
    VIDEO_FILE_EMPTY: { exit: "usage", description: "The file holds no bytes to upload." },
    UPLOAD_UNFINISHED: {
      exit: "failure",
      description:
        "The Video was uploaded, but setting its thumbnail or adding it to the Playlist failed; details.video is the Video and details.failed names each failed step with its own code, details and a hint naming its finish call. Finish those steps with finish, never by re-running the upload, which uploads the Video again.",
    },
  },
  examples: [
    { input: { file: "chapter-1.mp4", title: "Chapter 1", madeForKids: false } },
    {
      description: "A Scheduled Video with its metadata",
      input: {
        file: "chapter-2.mp4",
        title: "Chapter 2",
        description: "The second chapter.",
        tags: ["audiobook"],
        category: "22",
        language: "vi",
        publishAt: "2026-12-01T19:00:00+07:00",
        madeForKids: false,
      },
    },
    {
      description: "With its thumbnail, into a Playlist",
      input: {
        file: "chapter-3.mp4",
        title: "Chapter 3",
        madeForKids: false,
        thumbnail: "chapter-3.jpg",
        playlist: "PLxxxxxxxxxxx",
      },
    },
  ],
  plan: async ({ file: path, thumbnail, playlist, ...video }, ctx): Promise<UploadPlan> => {
    ctx.publishTime.check(video.publishAt);
    const file = await ctx.openFile(path);
    if (file.size === 0) throw ctx.fail("VIDEO_FILE_EMPTY", `${path} holds no bytes.`);
    return {
      file,
      video,
      ...(thumbnail === undefined
        ? {}
        : {
            thumbnail: {
              path: thumbnail,
              image: await ctx.thumbnails.check(await ctx.openFile(thumbnail)),
            },
          }),
      ...(playlist === undefined ? {} : { playlist: await ctx.playlists.find(playlist) }),
    };
  },
  apply: async ({ file, video, thumbnail, playlist }, ctx) => {
    const account = ctx.auth.account?.key;
    const finishLine = (words: readonly string[]): string =>
      shellLine(["yt", ...words, ...(account === undefined ? [] : ["--account", account])]);

    const runSteps = async (videoId: VideoId): Promise<readonly StepOutcome[]> => [
      ...(thumbnail === undefined
        ? []
        : [
            await tryStep(
              async () => {
                const { id: _, ...set } = await ctx.thumbnails.set(videoId, thumbnail.image);
                return { thumbnail: set };
              },
              {
                step: "thumbnail",
                doing: "setting its thumbnail",
                finish: finishLine([
                  "video",
                  "thumbnail",
                  "set",
                  "--id",
                  videoId,
                  "--image",
                  thumbnail.path,
                ]),
              },
            ),
          ]),
      ...(playlist === undefined
        ? []
        : [
            await tryStep(
              async () => ({ playlistItem: await ctx.playlists.addItem(playlist.id, videoId) }),
              {
                step: "playlist",
                doing: `adding it to Playlist ${playlist.id}`,
                finish: finishLine([
                  "playlist",
                  "item",
                  "add",
                  "--playlist",
                  playlist.id,
                  "--video",
                  videoId,
                ]),
              },
            ),
          ]),
    ];

    const unfinished = (
      created: UploadedVideo,
      failures: readonly [StepFailure, ...StepFailure[]],
    ): CliError =>
      ctx.fail(
        "UPLOAD_UNFINISHED",
        `Video ${created.id} was uploaded, but ${failures
          .map(({ doing, error }) => `${doing} failed with ${error.code}: ${error.message}`)
          .join("; and ")}`,
        {
          cause: failures[0].error,
          hint: `Do not re-run the upload: Video ${created.id} exists, and a re-run uploads it again. Once the cause is fixed, finish with ${failures
            .map(({ finish }) => finish)
            .join(" and ")}`,
          details: { video: created, failed: failures.map(reportOf) },
        },
      );

    const created = await ctx.upload.video(file, video);
    const outcomes = await runSteps(created.id);
    const { failures, finished } = outcomes.reduce<StepsSplit>(
      (split, outcome) =>
        outcome.kind === "failed"
          ? { ...split, failures: [...split.failures, outcome.failure] }
          : { ...split, finished: { ...split.finished, ...outcome.finished } },
      { failures: [], finished: {} },
    );
    const [firstFailure, ...moreFailures] = failures;
    if (firstFailure !== undefined) throw unfinished(created, [firstFailure, ...moreFailures]);
    return { ...created, ...finished };
  },
  render: (video) =>
    [
      `${video.title} (${video.privacy === "scheduled" ? `scheduled for ${video.scheduledAt}` : video.privacy})`,
      video.url,
      `upload status: ${video.uploadStatus}`,
      ...(video.thumbnail === undefined ? [] : [`thumbnail: ${video.thumbnail.url}`]),
      ...(video.playlistItem === undefined
        ? []
        : [
            `in Playlist ${video.playlistItem.playlistId} at position ${video.playlistItem.position}`,
          ]),
    ].join("\n"),
});
