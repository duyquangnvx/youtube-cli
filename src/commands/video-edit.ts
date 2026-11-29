import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { Thumbnail, thumbnails } from "../thumbnail.ts";
import {
  Video,
  VideoId,
  videos,
  YoutubePrivacy,
  type ScheduleEdit,
  type VideoEdits,
} from "../video.ts";

const MAX_TITLE_LENGTH = 100;
const MAX_DESCRIPTION_LENGTH = 5000;

const Schedule = z.discriminatedUnion("privacy", [
  z.object({ privacy: YoutubePrivacy }),
  z.object({ privacy: z.literal("scheduled"), scheduledAt: z.iso.datetime({ offset: true }) }),
]);

const changeOf = <T extends z.ZodType>(value: T, what: string) =>
  z
    .object({ from: value.describe(`The ${what} before`), to: value.describe(`The ${what} after`) })
    .optional()
    .describe(`The ${what}, when the call changes it`);

const Changes = z.object({
  title: changeOf(z.string(), "title"),
  description: changeOf(z.string(), "description"),
  tags: changeOf(z.array(z.string()), "tags"),
  categoryId: changeOf(z.string(), "category id"),
  language: changeOf(z.string().nullable(), "language of the title and description"),
  madeForKids: changeOf(z.boolean().nullable(), "made-for-kids declaration"),
  schedule: changeOf(Schedule, "privacy, with scheduledAt when it is a Scheduled Video"),
});

type Changes = z.infer<typeof Changes>;

const scheduleOf = (video: Video): ScheduleEdit =>
  video.privacy === "scheduled"
    ? { privacy: "scheduled", scheduledAt: video.scheduledAt }
    : { privacy: video.privacy };

const changed = <T>(from: T, to: T | undefined) => (to === undefined ? {} : { from, to });

const changesOf = (before: Video, edits: VideoEdits): Changes =>
  Object.fromEntries(
    Object.entries({
      title: changed(before.title, edits.title),
      description: changed(before.description, edits.description),
      tags: changed(before.tags, edits.tags),
      categoryId: changed(before.categoryId, edits.categoryId),
      language: changed(before.language, edits.language),
      madeForKids: changed(before.madeForKids, edits.madeForKids),
      schedule: changed(scheduleOf(before), edits.schedule),
    }).filter(([, change]) => "to" in change),
  );

const editsOf = (changes: Changes): VideoEdits => ({
  title: changes.title?.to,
  description: changes.description?.to,
  tags: changes.tags?.to,
  categoryId: changes.categoryId?.to,
  language: changes.language?.to ?? undefined,
  madeForKids: changes.madeForKids?.to ?? undefined,
  schedule: changes.schedule?.to,
});

interface ScheduleFlags {
  readonly privacy: z.infer<typeof YoutubePrivacy> | undefined;
  readonly publishAt: string | undefined;
  readonly unschedule: boolean;
}

type ScheduleOutcome =
  | { readonly ok: true; readonly schedule: ScheduleEdit | undefined }
  | { readonly ok: false; readonly reason: "published" | "not-scheduled" };

const newScheduleOf = (
  before: Video,
  { privacy, publishAt, unschedule }: ScheduleFlags,
): ScheduleOutcome => {
  if (publishAt !== undefined) {
    return before.privacy === "public" || before.privacy === "unlisted"
      ? { ok: false, reason: "published" }
      : { ok: true, schedule: { privacy: "scheduled", scheduledAt: publishAt } };
  }
  if (unschedule) {
    return before.privacy === "scheduled"
      ? { ok: true, schedule: { privacy: privacy ?? "private" } }
      : { ok: false, reason: "not-scheduled" };
  }
  if (privacy === undefined) return { ok: true, schedule: undefined };
  return before.privacy === "scheduled" && privacy === "private"
    ? { ok: true, schedule: undefined }
    : { ok: true, schedule: { privacy } };
};

const CHANGEABLE = [
  "title",
  "description",
  "tags",
  "category",
  "language",
  "privacy",
  "publishAt",
  "madeForKids",
] as const;

const VideoIdInput = VideoId.describe("The Video id, from yt video list");

const update = defineCommand({
  description:
    "Change a Video's title, description, tags, category, language, privacy, schedule or made-for-kids declaration, keeping every field not passed as it is.",
  input: z
    .object({
      id: VideoIdInput,
      title: z
        .string()
        .min(1)
        .max(MAX_TITLE_LENGTH)
        .optional()
        .describe("The new title, up to 100 characters"),
      description: z
        .string()
        .max(MAX_DESCRIPTION_LENGTH)
        .optional()
        .describe("The new description, up to 5000 characters; an empty one clears it"),
      tags: z
        .array(z.string().min(1))
        .optional()
        .describe("The new tags, replacing every tag; '[]' clears them"),
      category: z
        .string()
        .regex(/^\d+$/, "A category is YouTube's numeric category id")
        .optional()
        .describe("The new category id, such as 22 (People & Blogs) or 27 (Education)"),
      language: z
        .string()
        .min(1)
        .optional()
        .describe("The new language of the title and description, as a code such as vi or en"),
      privacy: YoutubePrivacy.optional().describe(
        "The new privacy: public, unlisted or private. On a Scheduled Video, public or unlisted publishes it now and drops the schedule; private keeps the schedule unless --unschedule is passed",
      ),
      publishAt: z.iso
        .datetime({ offset: true })
        .optional()
        .describe(
          "Schedule or reschedule the Video: when YouTube makes it public, an ISO time with its offset in the future. Only a private Video that has never been published can be scheduled",
        ),
      unschedule: z
        .boolean()
        .default(false)
        .describe(
          "Drop a Scheduled Video's schedule; it stays private unless --privacy says otherwise",
        ),
      madeForKids: z
        .boolean()
        .optional()
        .describe(
          "Declare the Video made for kids, or not with --no-made-for-kids; this legal declaration also turns off personalised ads and Comments",
        ),
    })
    .refine((edits) => edits.unschedule || CHANGEABLE.some((field) => edits[field] !== undefined), {
      message:
        "Pass at least one field to change: --title, --description, --tags, --category, --language, --privacy, --publish-at, --unschedule or --made-for-kids",
    })
    .refine(
      ({ publishAt, privacy }) => publishAt === undefined || (privacy ?? "private") === "private",
      {
        path: ["privacy"],
        message: "A Video with --publish-at stays private until then; leave --privacy out",
      },
    )
    .refine(({ publishAt, unschedule }) => publishAt === undefined || !unschedule, {
      path: ["unschedule"],
      message: "Pass --publish-at to reschedule or --unschedule to drop the schedule, not both",
    }),
  output: Video,
  positionals: ["id"],
  effect: "write",
  target: "id",
  uses: { videos },
  errors: {
    PUBLISH_AT_PAST: {
      exit: "usage",
      description: "--publish-at is not in the future; nothing was changed.",
    },
    VIDEO_NOT_SCHEDULED: {
      exit: "usage",
      description: "--unschedule was passed for a Video that is not a Scheduled Video.",
    },
  },
  examples: [
    { input: { id: "9t4duGG15pE", title: "Chapter 1, read aloud", unschedule: false } },
    {
      description: "Reschedule a Scheduled Video",
      input: { id: "9t4duGG15pE", publishAt: "2026-12-24T19:00:00+07:00", unschedule: false },
    },
    { description: "Drop a schedule", input: { id: "9t4duGG15pE", unschedule: true } },
  ],
  plan: async ({ id, category, privacy, publishAt, unschedule, ...fields }, ctx) => {
    const now = ctx.clock.now();
    if (publishAt !== undefined && Date.parse(publishAt) <= now) {
      throw ctx.fail(
        "PUBLISH_AT_PAST",
        `--publish-at ${publishAt} is not after now, ${new Date(now).toISOString()}.`,
        { hint: "Give a time in the future, with its offset, such as 2026-12-01T19:00:00+07:00." },
      );
    }
    const before = await ctx.videos.find(id);
    if (before === undefined) {
      throw ctx.fail("YOUTUBE_NOT_FOUND", `YouTube has no Video with id ${id}.`, {
        details: { id },
        hint: "Check the id with yt video list: the Video was deleted, or it is not this Channel's.",
      });
    }
    const outcome = newScheduleOf(before, { privacy, publishAt, unschedule });
    if (!outcome.ok && outcome.reason === "published") {
      throw ctx.fail(
        "YOUTUBE_SCHEDULE_INVALID",
        `Video ${id} is ${before.privacy}, so it was already published and a schedule can no longer apply.`,
        {
          details: { id, privacy: before.privacy },
          hint: "Only a private Video that has never been published can be scheduled.",
        },
      );
    }
    if (!outcome.ok) {
      throw ctx.fail(
        "VIDEO_NOT_SCHEDULED",
        `Video ${id} is ${before.privacy}, not a Scheduled Video, so it has no schedule to drop.`,
        { details: { id, privacy: before.privacy } },
      );
    }
    return {
      id,
      changes: changesOf(before, { ...fields, categoryId: category, schedule: outcome.schedule }),
    };
  },
  apply: ({ id, changes }, ctx) => ctx.videos.replace(id, editsOf(changes)),
});

const thumbnailSet = defineCommand({
  description:
    "Replace a Video's thumbnail, a Short's included, with a JPEG or PNG image of at most 50 MB.",
  input: z.object({
    id: VideoIdInput,
    image: z.string().min(1).describe("Path to the JPEG or PNG image"),
  }),
  output: Thumbnail,
  positionals: ["id", "image"],
  effect: "write",
  target: "id",
  uses: { thumbnails },
  examples: [{ input: { id: "9t4duGG15pE", image: "chapter-1.jpg" } }],
  plan: async ({ id, image }, ctx) => ({
    id,
    image: await ctx.thumbnails.check(await ctx.openFile(image)),
  }),
  apply: ({ id, image }, ctx) => ctx.thumbnails.set(id, image),
});

const remove = defineCommand({
  description:
    "Delete a Video from the Channel for good, Comments and Insights included. Needs --confirm with the Video id.",
  input: z.object({ id: VideoIdInput }),
  output: Video,
  positionals: ["id"],
  effect: "destructive",
  target: "id",
  uses: { videos },
  examples: [{ input: { id: "9t4duGG15pE" } }],
  plan: async ({ id }, ctx) => {
    const video = await ctx.videos.find(id);
    if (video === undefined) {
      throw ctx.fail("YOUTUBE_NOT_FOUND", `YouTube has no Video with id ${id}.`, {
        details: { id },
        hint: "Check the id with yt video list: the Video was deleted, or it is not this Channel's.",
      });
    }
    return { delete: video };
  },
  apply: async ({ delete: video }, ctx) => {
    await ctx.videos.remove(video.id);
    return video;
  },
});

export const videoEditCommands = { update, thumbnail: { set: thumbnailSet }, delete: remove };
