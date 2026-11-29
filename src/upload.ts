import { CliError, defineResource } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import { PlaylistId, PlaylistItem, playlists } from "./playlists.ts";
import { Thumbnail, thumbnails } from "./thumbnail.ts";
import {
  PUBLISH_AT_STAYS_PRIVATE,
  publishAtStaysPrivate,
  scheduleFromYoutube,
  Time,
  UploadStatus,
  Video,
  VideoId,
  VideoMetadata,
  YoutubePrivacy,
} from "./video.ts";
import { RESUME_INCOMPLETE, youtube, youtubeErrors, type UploadAnswer } from "./youtube.ts";

const KIB = 1024;
const MS_PER_SECOND = 1000;
const UPLOAD_GRANULE_BYTES = 256 * KIB;
const CHUNK_BYTES = 32 * UPLOAD_GRANULE_BYTES;
const NOT_FOUND = 404;
const MAX_RESUMES = 5;
const FIRST_RESUME_WAIT_MS = 1000;
const RECEIVED_RANGE = /^bytes=0-(\d+)$/;
const WATCH_URL = "https://www.youtube.com/watch?v=";

export const UploadInput = z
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

const UPLOADED_FIELDS = { id: true, title: true, uploadStatus: true } as const;
const Url = { url: z.string().describe("Where the Video plays on YouTube") };
const [PublishedVideo, ScheduledVideo] = Video.options;

const CreatedVideo = z.discriminatedUnion("privacy", [
  PublishedVideo.pick({ ...UPLOADED_FIELDS, privacy: true, publishedAt: true }).extend(Url),
  ScheduledVideo.pick({ ...UPLOADED_FIELDS, privacy: true, scheduledAt: true }).extend(Url),
]);
type CreatedVideo = z.infer<typeof CreatedVideo>;

const FinishedSteps = z.object({
  thumbnail: Thumbnail.omit({ id: true }).optional().describe("The thumbnail set from --thumbnail"),
  playlistItem: PlaylistItem.optional().describe(
    "The Playlist item that holds the Video in the --playlist Playlist",
  ),
});
type FinishedSteps = z.infer<typeof FinishedSteps>;

const [CreatedPublished, CreatedScheduled] = CreatedVideo.options;

export const UploadedVideo = z.discriminatedUnion("privacy", [
  CreatedPublished.extend(FinishedSteps.shape),
  CreatedScheduled.extend(FinishedSteps.shape),
]);
type UploadedVideo = z.infer<typeof UploadedVideo>;

export interface UploadSteps {
  readonly thumbnail?: { readonly path: string; readonly image: File };
  readonly playlist?: PlaylistId;
}

type StepName = "thumbnail" | "playlist";

interface StepFailure {
  readonly step: StepName;
  readonly error: CliError;
  readonly doing: string;
  readonly finish: string;
}

type StepOutcome =
  | { readonly kind: "done"; readonly finished: FinishedSteps }
  | { readonly kind: "failed"; readonly failure: StepFailure };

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

const SHELL_SAFE = /^[\w@%+=:,./-]+$/;

const shellWord = (word: string): string =>
  SHELL_SAFE.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;

const InsertedVideo = z.object({
  id: VideoId,
  snippet: z.object({ title: z.string(), publishedAt: Time }),
  status: z.object({
    uploadStatus: UploadStatus,
    privacyStatus: YoutubePrivacy,
    publishAt: Time.optional(),
  }),
});

const UPLOAD_HOST = "www.googleapis.com";
const UPLOAD_PATH = "/upload/";

const SessionUrl = z.url({ protocol: /^https$/ }).refine((url) => {
  const { hostname, pathname } = new URL(url);
  return hostname === UPLOAD_HOST && pathname.startsWith(UPLOAD_PATH);
});
const SessionGone = z.object({ httpCode: z.literal(NOT_FOUND) });
const RetryAt = z.object({ retryAt: Time });

type Offset = { readonly kind: "at"; readonly byte: number } | { readonly kind: "ask" };

const START: Offset = { kind: "at", byte: 0 };
const ASK: Offset = { kind: "ask" };

type Put =
  | { readonly kind: "answered"; readonly answer: UploadAnswer }
  | { readonly kind: "lost"; readonly error: CliError }
  | { readonly kind: "expired"; readonly error: CliError };

interface Attempt {
  readonly contentRange: string;
  readonly content: Blob | string;
  readonly final: boolean;
}

const insertOf = (video: VideoMetadata) => ({
  snippet: {
    title: video.title,
    ...(video.description === undefined ? {} : { description: video.description }),
    ...(video.tags === undefined ? {} : { tags: video.tags }),
    ...(video.category === undefined ? {} : { categoryId: video.category }),
    ...(video.language === undefined
      ? {}
      : { defaultLanguage: video.language, defaultAudioLanguage: video.language }),
  },
  status: {
    privacyStatus: video.privacy,
    ...(video.publishAt === undefined ? {} : { publishAt: video.publishAt }),
    selfDeclaredMadeForKids: video.madeForKids,
  },
});

export const upload = defineResource({
  uses: { youtube, auth, thumbnails, playlists },
  errors: {
    UPLOAD_UNFINISHED: {
      exit: "failure",
      description:
        "The Video was uploaded, but setting its thumbnail or adding it to the Playlist failed; details.video is the Video and details.failed names each failed step. Finish those steps with the commands the hint names: re-running the upload uploads the Video again.",
    },
    YOUTUBE_INVALID: youtubeErrors.YOUTUBE_INVALID,
    UPLOAD_STALLED: {
      exit: "retryable",
      description:
        "YouTube kept answering without taking more of the file, so no Video was created; re-run the same call.",
    },
    UPLOAD_UNCONFIRMED: {
      exit: "failure",
      description:
        "The whole file was sent but YouTube's answer was lost, so the Video may exist; check before re-running, or it is uploaded twice.",
    },
  },
  create: (ctx) => {
    const invalid = (message: string): CliError =>
      ctx.fail("YOUTUBE_INVALID", `The upload session ${message}`);

    const msUntil = (at: number): number => Math.max(0, at - ctx.clock.now());

    const retryAfterMs = (answer: UploadAnswer): number | undefined => {
      const value = answer.headers.get("retry-after")?.trim() ?? "";
      if (/^\d+$/.test(value)) return Number(value) * MS_PER_SECOND;
      const at = Date.parse(value);
      return Number.isNaN(at) ? undefined : msUntil(at);
    };

    const askedWaitMs = (step: Put): number | undefined => {
      if (step.kind === "answered") return retryAfterMs(step.answer);
      const retryAt = RetryAt.safeParse(step.error.details).data?.retryAt;
      return retryAt === undefined ? undefined : msUntil(Date.parse(retryAt));
    };

    const startSession = async (file: File, video: VideoMetadata): Promise<string> => {
      const answer = await ctx.youtube.upload({
        method: "POST",
        to: {
          kind: "uploadHost",
          request: { path: "/videos", query: { uploadType: "resumable", part: "snippet,status" } },
        },
        headers: {
          "content-type": "application/json; charset=UTF-8",
          "x-upload-content-length": String(file.size),
          "x-upload-content-type": file.type === "" ? "application/octet-stream" : file.type,
        },
        content: JSON.stringify(insertOf(video)),
        idempotent: true,
      });
      const location = answer.headers.get("location");
      const session = SessionUrl.safeParse(location);
      if (!session.success)
        throw invalid(
          `start answered ${answer.httpCode} with Location ${location ?? "missing"}, not a URL on https://${UPLOAD_HOST}${UPLOAD_PATH}.`,
        );
      return session.data;
    };

    const receivedOf = (answer: UploadAnswer): number => {
      const range = answer.headers.get("range");
      if (range === null) return 0;
      const last = RECEIVED_RANGE.exec(range)?.[1];
      if (last === undefined)
        throw invalid(`answered 308 with Range "${range}", not bytes=0-<last>.`);
      return Number(last) + 1;
    };

    const sendFile = async (file: File, video: VideoMetadata): Promise<UploadAnswer> => {
      let session = await startSession(file, video);

      const attemptAt = (offset: Offset): Attempt => {
        if (offset.kind === "ask")
          return { contentRange: `bytes */${file.size}`, content: "", final: false };
        const end = Math.min(offset.byte + CHUNK_BYTES, file.size);
        return {
          contentRange: `bytes ${offset.byte}-${end - 1}/${file.size}`,
          content: file.slice(offset.byte, end),
          final: end === file.size,
        };
      };

      const put = async ({ contentRange, content }: Attempt): Promise<Put> => {
        try {
          const answer = await ctx.youtube.upload({
            method: "PUT",
            to: { kind: "session", url: session },
            headers: { "content-range": contentRange },
            content,
          });
          return { kind: "answered", answer };
        } catch (error) {
          if (!(error instanceof CliError)) throw error;
          if (error.code === "UNAVAILABLE") return { kind: "lost", error };
          if (SessionGone.safeParse(error.details).success) return { kind: "expired", error };
          throw error;
        }
      };

      const gaveUp = (step: Put, offset: Offset, finalLost: boolean): CliError => {
        if (step.kind === "answered") {
          const at = offset.kind === "at" ? offset.byte : "its last offset";
          return ctx.fail(
            "UPLOAD_STALLED",
            `The upload session took no byte past ${at} after ${MAX_RESUMES} tries.`,
            { hint: "Re-run the same call; it sends the file from the start." },
          );
        }
        if (!finalLost) return step.error;
        const listed = video.publishAt === undefined ? video.privacy : "scheduled";
        return ctx.fail(
          "UPLOAD_UNCONFIRMED",
          `The whole file was sent, but YouTube's answer to it was lost: ${step.error.message}`,
          {
            cause: step.error,
            hint: `The Video may exist. Check with yt video list --privacy ${listed}, with the same --account, for a Video titled "${video.title}" before re-running: a re-run uploads it again.`,
          },
        );
      };

      let restarted = false;
      let offset: Offset = START;
      let failures = 0;
      let finalLost = false;
      for (;;) {
        const attempt = attemptAt(offset);
        const step = await put(attempt);
        switch (step.kind) {
          case "lost":
            finalLost ||= attempt.final;
            break;
          case "expired":
            if (restarted || finalLost) throw gaveUp(step, offset, finalLost);
            restarted = true;
            session = await startSession(file, video);
            offset = START;
            failures = 0;
            continue;
          case "answered": {
            if (step.answer.httpCode !== RESUME_INCOMPLETE) return step.answer;
            finalLost = false;
            const received = receivedOf(step.answer);
            if (offset.kind === "ask" || received > offset.byte) {
              if (offset.kind === "at") failures = 0;
              offset = { kind: "at", byte: received };
              const wait = retryAfterMs(step.answer);
              if (wait !== undefined) await ctx.clock.sleep(wait, ctx.signal);
              continue;
            }
            break;
          }
        }
        if (failures >= MAX_RESUMES) throw gaveUp(step, offset, finalLost);
        const backoff = FIRST_RESUME_WAIT_MS * 2 ** failures;
        await ctx.clock.sleep(Math.max(backoff, askedWaitMs(step) ?? 0), ctx.signal);
        failures += 1;
        offset = ASK;
      }
    };

    const createVideo = async (file: File, video: VideoMetadata): Promise<CreatedVideo> => {
      const answer = await sendFile(file, video);
      const { id, snippet, status } = await answer.read(InsertedVideo);
      return {
        id,
        url: `${WATCH_URL}${id}`,
        title: snippet.title,
        uploadStatus: status.uploadStatus,
        ...scheduleFromYoutube({ ...status, publishedAt: snippet.publishedAt }),
      };
    };

    const finishSteps = async (
      videoId: VideoId,
      { thumbnail, playlist }: UploadSteps,
    ): Promise<readonly StepOutcome[]> => {
      const account = shellWord(ctx.auth.account?.key ?? "<channel>");
      const thumbnailOutcome =
        thumbnail === undefined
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
                  finish: `yt video thumbnail set ${videoId} ${shellWord(thumbnail.path)} --account ${account}`,
                },
              ),
            ];
      const playlistOutcome =
        playlist === undefined
          ? []
          : [
              await tryStep(
                async () => ({ playlistItem: await ctx.playlists.addItem(playlist, videoId) }),
                {
                  step: "playlist",
                  doing: `adding it to Playlist ${playlist}`,
                  finish: `yt playlist item add ${playlist} ${videoId} --account ${account}`,
                },
              ),
            ];
      return [...thumbnailOutcome, ...playlistOutcome];
    };

    const unfinished = (video: CreatedVideo, failures: readonly StepFailure[]): CliError =>
      ctx.fail(
        "UPLOAD_UNFINISHED",
        `Video ${video.id} was uploaded, but ${failures
          .map(({ doing, error }) => `${doing} failed with ${error.code}: ${error.message}`)
          .join("; and ")}`,
        {
          ...(failures[0] === undefined ? {} : { cause: failures[0].error }),
          hint: `Do not re-run the upload: Video ${video.id} exists, and a re-run uploads it again. Once the cause is fixed, finish with ${failures
            .map(({ finish }) => finish)
            .join(" and ")}`,
          details: {
            video,
            failed: failures.map(({ step, error, finish }) => ({
              step,
              code: error.code,
              message: error.message,
              finish,
            })),
          },
        },
      );

    const uploadVideo = async (
      file: File,
      video: VideoMetadata,
      steps: UploadSteps,
    ): Promise<UploadedVideo> => {
      const created = await createVideo(file, video);
      const outcomes = await finishSteps(created.id, steps);
      const failures = outcomes.flatMap((outcome) =>
        outcome.kind === "failed" ? [outcome.failure] : [],
      );
      if (failures.length > 0) throw unfinished(created, failures);
      return outcomes.reduce<UploadedVideo>(
        (done, outcome) => (outcome.kind === "done" ? { ...done, ...outcome.finished } : done),
        created,
      );
    };

    return { video: uploadVideo };
  },
});
