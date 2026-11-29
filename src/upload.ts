import { CliError, defineResource } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { scheduleFromYoutube, Time, UploadStatus, Video, YoutubePrivacy } from "./video.ts";
import { RESUME_INCOMPLETE, youtube, youtubeErrors, type UploadAnswer } from "./youtube.ts";

const KIB = 1024;
const MS_PER_SECOND = 1000;
const UPLOAD_GRANULE_BYTES = 256 * KIB;
const CHUNK_BYTES = 32 * UPLOAD_GRANULE_BYTES;
const NOT_FOUND = 404;
const MAX_RESUMES = 5;
const FIRST_RESUME_WAIT_MS = 1000;
const MAX_TITLE_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 5000;
const RECEIVED_RANGE = /^bytes=0-(\d+)$/;
const WATCH_URL = "https://www.youtube.com/watch?v=";

const VideoMetadata = z.object({
  title: z
    .string()
    .min(1)
    .max(MAX_TITLE_LENGTH)
    .describe(`The Video's title, up to ${MAX_TITLE_LENGTH} characters`),
  description: z
    .string()
    .max(MAX_DESCRIPTION_LENGTH)
    .optional()
    .describe(`The Video's description, up to ${MAX_DESCRIPTION_LENGTH} characters`),
  tags: z.array(z.string().min(1)).optional().describe("Tags for search"),
  category: z
    .string()
    .regex(/^\d+$/)
    .optional()
    .describe("YouTube's video category id, such as 22 (People & Blogs) or 27 (Education)"),
  language: z
    .string()
    .min(1)
    .optional()
    .describe("The language of the title, description and audio, as a code such as vi or en"),
  privacy: YoutubePrivacy.default("private").describe(
    "Who can watch the Video; private with --publish-at",
  ),
  publishAt: Time.optional().describe(
    "When YouTube makes the Video public, an ISO time with its offset in the future; makes it a Scheduled Video",
  ),
  madeForKids: z
    .boolean()
    .describe(
      "Whether the Video is made for kids, a legal declaration that also turns off personalised ads and Comments; required, --no-made-for-kids for not",
    ),
});
type VideoMetadata = z.infer<typeof VideoMetadata>;

export const UploadInput = z
  .object({
    file: z.string().min(1).describe("Path to the video file to upload"),
    ...VideoMetadata.shape,
  })
  .refine((video) => video.publishAt === undefined || video.privacy === "private", {
    path: ["privacy"],
    message: "A Video with --publish-at stays private until then; leave --privacy out.",
  });

const UPLOADED_FIELDS = { id: true, title: true, uploadStatus: true } as const;
const Url = { url: z.string().describe("Where the Video plays on YouTube") };
const [PublishedVideo, ScheduledVideo] = Video.options;

export const UploadedVideo = z.discriminatedUnion("privacy", [
  PublishedVideo.pick({ ...UPLOADED_FIELDS, privacy: true, publishedAt: true }).extend(Url),
  ScheduledVideo.pick({ ...UPLOADED_FIELDS, privacy: true, scheduledAt: true }).extend(Url),
]);
type UploadedVideo = z.infer<typeof UploadedVideo>;

const InsertedVideo = z.object({
  id: z.string(),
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
  uses: { youtube },
  errors: {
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
          kind: "start",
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

    const createVideo = async (file: File, video: VideoMetadata): Promise<UploadedVideo> => {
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

    return { video: createVideo };
  },
});
