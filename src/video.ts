import { z } from "zod";

const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_HOUR = 3_600;
const SECONDS_PER_MINUTE = 60;

const ISO_DURATION = /^P(?!$)(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

const IsoDuration = z
  .string()
  .regex(ISO_DURATION, "Expected an ISO 8601 duration such as PT4M13S")
  .transform((duration) => {
    const [, days, hours, minutes, seconds] = ISO_DURATION.exec(duration) ?? [];
    return (
      Number(days ?? 0) * SECONDS_PER_DAY +
      Number(hours ?? 0) * SECONDS_PER_HOUR +
      Number(minutes ?? 0) * SECONDS_PER_MINUTE +
      Number(seconds ?? 0)
    );
  });

const Count = z.number().int().nonnegative();
const CountString = z.string().regex(/^\d+$/).transform(Number);
const Time = z.iso.datetime({ offset: true });

const YoutubePrivacy = z.enum(["public", "unlisted", "private"]);
const UploadStatus = z.enum(["uploaded", "processed", "failed", "rejected", "deleted"]);
const ProcessingStatus = z.enum(["processing", "succeeded", "failed", "terminated"]);

export const VIDEO_PARTS = "snippet,status,statistics,contentDetails,processingDetails";

export const YoutubeVideo = z.object({
  id: z.string(),
  snippet: z.object({
    publishedAt: Time,
    title: z.string(),
    description: z.string(),
    tags: z.array(z.string()).default([]),
    categoryId: z.string(),
    defaultLanguage: z.string().optional(),
    defaultAudioLanguage: z.string().optional(),
  }),
  contentDetails: z.object({ duration: IsoDuration }),
  status: z.object({
    uploadStatus: UploadStatus,
    privacyStatus: YoutubePrivacy,
    publishAt: Time.optional(),
    madeForKids: z.boolean(),
  }),
  statistics: z.object({
    viewCount: CountString,
    likeCount: CountString.optional(),
    commentCount: CountString.optional(),
  }),
  processingDetails: z.object({ processingStatus: ProcessingStatus }).optional(),
});

type YoutubeVideo = z.infer<typeof YoutubeVideo>;

export const VideoPrivacy = z.enum([...YoutubePrivacy.options, "scheduled"]);

export const Video = z.object({
  id: z.string().describe("The Video id"),
  title: z.string().describe("The Video's title"),
  description: z.string().describe("The Video's description"),
  tags: z.array(z.string()).describe("The Video's tags"),
  categoryId: z.string().describe("YouTube's category id, such as 22 for People & Blogs"),
  language: z
    .string()
    .nullable()
    .describe("The language of the title and description, as a BCP-47 code; null when unset"),
  audioLanguage: z
    .string()
    .nullable()
    .describe("The language spoken in the Video, as a BCP-47 code; null when unset"),
  privacy: VideoPrivacy.describe(
    "public, unlisted or private; scheduled for a Scheduled Video, a private Video YouTube makes public at scheduledAt",
  ),
  publishedAt: Time.nullable().describe(
    "When YouTube published the Video, or uploaded it if it was never public; null for a Scheduled Video",
  ),
  scheduledAt: Time.nullable().describe(
    "When YouTube will make a Scheduled Video public; null for any other Video",
  ),
  madeForKids: z.boolean().describe("Whether the Video is made for kids"),
  durationSeconds: Count.describe(
    "The Video's length in seconds; 0 until YouTube has processed it",
  ),
  viewCount: Count.describe("Views"),
  likeCount: Count.nullable().describe("Likes; null when the Channel hides them"),
  commentCount: Count.nullable().describe("Comments; null when comments are off"),
  uploadStatus: UploadStatus.describe(
    "Where the upload stands: uploaded, processed, failed, rejected or deleted",
  ),
  processingStatus: ProcessingStatus.nullable().describe(
    "Where YouTube's processing stands; null when YouTube does not report it",
  ),
});

export type Video = z.infer<typeof Video>;

export const videoOf = ({
  id,
  snippet,
  contentDetails,
  status,
  statistics,
  processingDetails,
}: YoutubeVideo): Video => {
  const scheduledAt =
    status.privacyStatus === "private" && status.publishAt !== undefined ? status.publishAt : null;
  return {
    id,
    title: snippet.title,
    description: snippet.description,
    tags: snippet.tags,
    categoryId: snippet.categoryId,
    language: snippet.defaultLanguage ?? null,
    audioLanguage: snippet.defaultAudioLanguage ?? null,
    privacy: scheduledAt === null ? status.privacyStatus : "scheduled",
    publishedAt: scheduledAt === null ? snippet.publishedAt : null,
    scheduledAt,
    madeForKids: status.madeForKids,
    durationSeconds: contentDetails.duration,
    viewCount: statistics.viewCount,
    likeCount: statistics.likeCount ?? null,
    commentCount: statistics.commentCount ?? null,
    uploadStatus: status.uploadStatus,
    processingStatus: processingDetails?.processingStatus ?? null,
  };
};
