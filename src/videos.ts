import { defineResource, type FailOptions } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { channels } from "./channels.ts";

import {
  Count,
  CountString,
  SECONDS_PER_DAY,
  SECONDS_PER_HOUR,
  SECONDS_PER_MINUTE,
} from "./numbers.ts";
import { youtube, youtubeErrors, type JsonObject } from "./youtube.ts";

export const VideoId = z
  .string()
  .regex(/^[\w-]+$/, "A Video id holds only letters, digits, - and _")
  .brand<"VideoId">();
export type VideoId = z.infer<typeof VideoId>;

const ISO_DURATION = /^P(?!$)(?:(\d+)D)?(?:T(?=\d)(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

const IsoDuration = z.string().transform((duration, ctx) => {
  const match = ISO_DURATION.exec(duration);
  if (match === null) {
    ctx.addIssue({
      code: "custom",
      message: `Expected an ISO 8601 duration such as PT4M13S, got "${duration}"`,
    });
    return z.NEVER;
  }
  const [, days = "0", hours = "0", minutes = "0", seconds = "0"] = match;
  return (
    Number(days) * SECONDS_PER_DAY +
    Number(hours) * SECONDS_PER_HOUR +
    Number(minutes) * SECONDS_PER_MINUTE +
    Number(seconds)
  );
});

export const Time = z.iso.datetime({ offset: true });

export const YoutubePrivacy = z.enum(["public", "unlisted", "private"]);
export const UploadStatus = z.enum(["uploaded", "processed", "failed", "rejected", "deleted"]);
const ProcessingStatus = z.enum(["processing", "succeeded", "failed", "terminated"]);

const VIDEO_PARTS = "snippet,status,statistics,contentDetails,processingDetails";

const YoutubeVideo = z.object({
  id: VideoId,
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
    madeForKids: z.boolean().optional(),
  }),
  statistics: z.object({
    viewCount: CountString,
    likeCount: CountString.optional(),
    commentCount: CountString.optional(),
  }),
  processingDetails: z.object({ processingStatus: ProcessingStatus }).optional(),
});

type YoutubeVideo = z.infer<typeof YoutubeVideo>;

const GoogleParts = z.object({
  snippet: z.record(z.string(), z.json()),
  status: z.record(z.string(), z.json()),
});

const WholeVideo = YoutubeVideo.and(GoogleParts);
type WholeVideo = z.infer<typeof WholeVideo>;

const UpdatedParts = YoutubeVideo.pick({ snippet: true, status: true });

export const VideoPrivacy = z.enum([...YoutubePrivacy.options, "scheduled"]);

const Published = {
  privacy: YoutubePrivacy.describe("public, unlisted or private"),
  publishedAt: Time.describe(
    "YouTube's publish time: when the Video was made public, or when it was uploaded if it has never been public",
  ),
};

const Scheduled = {
  privacy: z
    .literal("scheduled")
    .describe("A Scheduled Video: private, never published, and made public at scheduledAt"),
  scheduledAt: Time.describe("When YouTube will make the Scheduled Video public"),
};

const SummaryFields = z.object({
  id: VideoId.describe("The Video id"),
  title: z.string().describe("The Video's title"),
  durationSeconds: Count.describe(
    "The Video's length in seconds; 0 until YouTube has processed it",
  ),
  viewCount: Count.describe("Views"),
});

const VideoFields = SummaryFields.extend({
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
  madeForKids: z
    .boolean()
    .nullable()
    .describe("Whether YouTube treats the Video as made for kids; null until it has decided"),
  likeCount: Count.nullable().describe("Likes; null when the Channel hides them"),
  commentCount: Count.nullable().describe("Comments; null when comments are off"),
  uploadStatus: UploadStatus.describe(
    "Where the upload stands: uploaded, processed, failed, rejected or deleted",
  ),
  processingStatus: ProcessingStatus.nullable().describe(
    "Where YouTube's processing stands; null when YouTube does not report it",
  ),
});

export const Video = z.discriminatedUnion("privacy", [
  VideoFields.extend(Published),
  VideoFields.extend(Scheduled),
]);

export type Video = z.infer<typeof Video>;

export const VideoSummary = z.discriminatedUnion("privacy", [
  SummaryFields.extend(Published),
  SummaryFields.extend(Scheduled),
]);

export type VideoSummary = z.infer<typeof VideoSummary>;

export const Schedule = z.discriminatedUnion("privacy", [z.object(Published), z.object(Scheduled)]);

export type Schedule = z.infer<typeof Schedule>;

type YoutubeSchedule = Pick<YoutubeVideo["status"], "privacyStatus" | "publishAt"> &
  Pick<YoutubeVideo["snippet"], "publishedAt">;

export const scheduleFromYoutube = ({
  privacyStatus,
  publishAt,
  publishedAt,
}: YoutubeSchedule): Schedule =>
  privacyStatus === "private" && publishAt !== undefined
    ? { privacy: "scheduled", scheduledAt: publishAt }
    : { privacy: privacyStatus, publishedAt };

export const scheduleOf = (video: Video): Schedule =>
  video.privacy === "scheduled"
    ? { privacy: video.privacy, scheduledAt: video.scheduledAt }
    : { privacy: video.privacy, publishedAt: video.publishedAt };

const summaryOf = (video: Video): VideoSummary => ({
  id: video.id,
  title: video.title,
  ...scheduleOf(video),
  durationSeconds: video.durationSeconds,
  viewCount: video.viewCount,
});

const videoOf = ({
  id,
  snippet,
  contentDetails,
  status,
  statistics,
  processingDetails,
}: YoutubeVideo): Video => {
  const fields = {
    id,
    title: snippet.title,
    description: snippet.description,
    tags: snippet.tags,
    categoryId: snippet.categoryId,
    language: snippet.defaultLanguage ?? null,
    audioLanguage: snippet.defaultAudioLanguage ?? null,
    madeForKids: status.madeForKids ?? null,
    durationSeconds: contentDetails.duration,
    viewCount: statistics.viewCount,
    likeCount: statistics.likeCount ?? null,
    commentCount: statistics.commentCount ?? null,
    uploadStatus: status.uploadStatus,
    processingStatus: processingDetails?.processingStatus ?? null,
  };
  const schedule = scheduleFromYoutube({ ...status, publishedAt: snippet.publishedAt });
  return { ...fields, ...schedule };
};

const YOUTUBE_MAX_RESULTS = 50;

const YoutubePlaylistItems = z.object({
  nextPageToken: z.string().optional(),
  items: z.array(z.object({ contentDetails: z.object({ videoId: VideoId }) })),
});

const YoutubeVideos = z.object({ items: z.array(WholeVideo).default([]) });

interface Page {
  readonly limit: number;
  readonly cursor: string | undefined;
}

interface Filter {
  readonly privacy: z.infer<typeof VideoPrivacy> | undefined;
}

interface VideoPage {
  readonly videos: readonly VideoSummary[];
  readonly cursor: string | null;
}

export const ScheduleEdit = z.discriminatedUnion("privacy", [
  z.object({ privacy: YoutubePrivacy }),
  z.object({ privacy: Scheduled.privacy, scheduledAt: Time }),
]);

export type ScheduleEdit = z.infer<typeof ScheduleEdit>;

export const VideoEdits = z
  .object({
    title: z.string(),
    description: z.string(),
    tags: z.array(z.string()),
    categoryId: z.string(),
    language: z.string(),
    madeForKids: z.boolean(),
    schedule: ScheduleEdit,
  })
  .partial();

export type VideoEdits = z.infer<typeof VideoEdits>;

const scheduleStatusOf = (schedule: ScheduleEdit) =>
  schedule.privacy === "scheduled"
    ? { privacyStatus: "private", publishAt: schedule.scheduledAt }
    : { privacyStatus: schedule.privacy };

const statusOf = (status: JsonObject, { schedule, madeForKids }: VideoEdits): JsonObject => {
  const { publishAt: _publishAt, ...unscheduled } = status;
  return {
    ...(schedule === undefined ? status : { ...unscheduled, ...scheduleStatusOf(schedule) }),
    ...(madeForKids === undefined ? {} : { selfDeclaredMadeForKids: madeForKids }),
  };
};

const partsOf = (
  id: string,
  snippet: JsonObject,
  status: JsonObject,
  edits: VideoEdits,
): JsonObject => ({
  id,
  snippet: {
    ...snippet,
    ...(edits.title === undefined ? {} : { title: edits.title }),
    ...(edits.description === undefined ? {} : { description: edits.description }),
    ...(edits.tags === undefined ? {} : { tags: edits.tags }),
    ...(edits.categoryId === undefined ? {} : { categoryId: edits.categoryId }),
    ...(edits.language === undefined
      ? {}
      : { defaultLanguage: edits.language, defaultAudioLanguage: edits.language }),
  },
  status: statusOf(status, edits),
});

type Lookup = FailOptions<z.ZodObject>["run"];

export interface Videos {
  readonly list: (page: Page, filter: Filter) => Promise<VideoPage>;
  readonly get: (id: VideoId, lookup?: Lookup) => Promise<Video>;
  readonly findMany: (ids: readonly string[]) => Promise<readonly Video[]>;
  readonly replace: (id: VideoId, edits: VideoEdits) => Promise<Video>;
  readonly remove: (id: VideoId) => Promise<void>;
}

export const videos = defineResource({
  uses: { youtube, channels },
  errors: {
    YOUTUBE_NOT_FOUND: youtubeErrors.YOUTUBE_NOT_FOUND,
    YOUTUBE_SCHEDULE_INVALID: youtubeErrors.YOUTUBE_SCHEDULE_INVALID,
  },
  create: (ctx): Videos => {
    const wholeByIds = async (ids: readonly string[]): Promise<readonly WholeVideo[]> => {
      const { items } = await ctx.youtube.get(
        { path: "/videos", query: { part: VIDEO_PARTS, id: ids.join(",") } },
        YoutubeVideos,
      );
      return items;
    };
    const wholeById = async (id: VideoId, lookup?: Lookup): Promise<WholeVideo> => {
      const [video] = await wholeByIds([id]);
      if (video === undefined) {
        throw ctx.fail("YOUTUBE_NOT_FOUND", `YouTube has no Video with id ${id}.`, {
          details: { id },
          hint: "Check the id: the Video was deleted, or it is not this Channel's to see.",
          ...(lookup === undefined ? {} : { run: lookup }),
        });
      }
      return video;
    };
    const byIds = async (ids: readonly string[]): Promise<readonly Video[]> =>
      (await wholeByIds(ids)).map(videoOf);
    return {
      list: async ({ limit, cursor }, { privacy }) => {
        const playlistId = await ctx.channels.uploadsPlaylistOfMine();
        const found: Video[] = [];
        let read = 0;
        let pageToken = cursor;
        do {
          const page = await ctx.youtube.get(
            {
              path: "/playlistItems",
              query: {
                part: "contentDetails",
                playlistId,
                maxResults: String(Math.min(limit - read, YOUTUBE_MAX_RESULTS)),
                ...(pageToken === undefined ? {} : { pageToken }),
              },
            },
            YoutubePlaylistItems,
          );
          read += page.items.length;
          pageToken = page.nextPageToken;
          const ids = page.items.map((item) => item.contentDetails.videoId);
          if (ids.length === 0) break;
          const byId = new Map((await byIds(ids)).map((video) => [video.id, video]));
          found.push(...ids.flatMap((id) => byId.get(id) ?? []));
        } while (pageToken !== undefined && read < limit);
        return {
          videos: found
            .filter((video) => privacy === undefined || video.privacy === privacy)
            .map(summaryOf),
          cursor: pageToken ?? null,
        };
      },
      get: async (id, lookup) => videoOf(await wholeById(id, lookup)),
      findMany: async (ids) => (ids.length === 0 ? [] : byIds(ids)),
      replace: async (id, edits) => {
        const current = await wholeById(id);
        const updated = await ctx.youtube.put(
          { path: "/videos", query: { part: "snippet,status" } },
          partsOf(current.id, current.snippet, current.status, edits),
          UpdatedParts,
        );
        const { schedule } = edits;
        if (schedule?.privacy === "scheduled" && updated.status.publishAt === undefined) {
          throw ctx.fail(
            "YOUTUBE_SCHEDULE_INVALID",
            `YouTube saved Video ${id} with no publish time, so the Video was published once or YouTube ignored the schedule; the other changes were saved.`,
            {
              details: { id, publishAt: schedule.scheduledAt },
              hint: "Only a private Video that has never been published can be scheduled; check it with yt video get.",
            },
          );
        }
        return videoOf({ ...current, ...updated });
      },
      remove: (id) => ctx.youtube.delete({ path: "/videos", query: { id } }),
    };
  },
});

const MAX_TITLE_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 5000;

export const VideoMetadata = z.object({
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
export type VideoMetadata = z.infer<typeof VideoMetadata>;

interface PublishTimed {
  readonly publishAt?: VideoMetadata["publishAt"];
  readonly privacy?: VideoMetadata["privacy"] | undefined;
}

export const publishAtStaysPrivate = ({ publishAt, privacy }: PublishTimed): boolean =>
  publishAt === undefined || (privacy ?? "private") === "private";

export const PUBLISH_AT_STAYS_PRIVATE = {
  path: ["privacy"],
  message: "A Video with --publish-at stays private until then; leave --privacy out",
};

export interface PublishTime {
  readonly check: (publishAt: string | undefined) => void;
}

export const publishTime = defineResource({
  errors: {
    PUBLISH_AT_PAST: {
      exit: "usage",
      description: "--publish-at is not in the future; nothing was sent to YouTube.",
    },
  },
  create: (ctx): PublishTime => ({
    check: (publishAt) => {
      const now = ctx.clock.now();
      if (publishAt === undefined || Date.parse(publishAt) > now) return;
      throw ctx.fail(
        "PUBLISH_AT_PAST",
        `--publish-at ${publishAt} is not after now, ${new Date(now).toISOString()}.`,
        { hint: "Give a time in the future, with its offset, such as 2026-12-01T19:00:00+07:00." },
      );
    },
  }),
});
