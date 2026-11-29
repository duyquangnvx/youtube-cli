import { isDeepStrictEqual } from "node:util";

import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "../auth.ts";
import { Thumbnail, thumbnails } from "../thumbnails.ts";
import { list } from "./video.ts";
import {
  PUBLISH_AT_STAYS_PRIVATE,
  publishAtStaysPrivate,
  publishTime,
  Schedule,
  ScheduleEdit,
  scheduleOf,
  Video,
  VideoEdits,
  VideoId,
  VideoMetadata,
  videos,
  YoutubePrivacy,
} from "../videos.ts";

const VideoIdInput = VideoId.describe("The Video id, from yt video list");

const change = <T extends z.ZodType>(value: T, what: string) =>
  z
    .object({
      from: value.nullable().describe(`The ${what} before; null when it was unset`),
      to: value.describe(`The ${what} after`),
    })
    .optional()
    .describe(`The ${what}, when the call changes it`);

const edited = VideoEdits.shape;

const Changes = z.object({
  title: change(edited.title.unwrap(), "title"),
  description: change(edited.description.unwrap(), "description"),
  tags: change(edited.tags.unwrap(), "tags"),
  categoryId: change(edited.categoryId.unwrap(), "category id"),
  language: change(edited.language.unwrap(), "language of the title and description"),
  audioLanguage: change(edited.language.unwrap(), "language spoken in the Video"),
  madeForKids: change(edited.madeForKids.unwrap(), "made-for-kids declaration"),
  schedule: z
    .object({
      from: Schedule.describe("The privacy and schedule before"),
      to: ScheduleEdit.describe("The privacy and schedule after"),
    })
    .optional()
    .describe("The privacy, with scheduledAt for a Scheduled Video, when the call changes it"),
});

type Changes = z.infer<typeof Changes>;

const differs = <T>(from: T | null, to: T | undefined): to is T =>
  to !== undefined && !isDeepStrictEqual(from, to);

const sameSchedule = (from: Schedule, to: ScheduleEdit): boolean =>
  from.privacy === "scheduled"
    ? to.privacy === "scheduled" && Date.parse(to.scheduledAt) === Date.parse(from.scheduledAt)
    : to.privacy === from.privacy;

const changesOf = (before: Video, edits: VideoEdits): Changes => {
  const { title, description, tags, categoryId, language, madeForKids, schedule } = edits;
  const languageChanges =
    differs(before.language, language) || differs(before.audioLanguage, language);
  const from = scheduleOf(before);
  return {
    ...(differs(before.title, title) ? { title: { from: before.title, to: title } } : {}),
    ...(differs(before.description, description)
      ? { description: { from: before.description, to: description } }
      : {}),
    ...(differs(before.tags, tags) ? { tags: { from: before.tags, to: tags } } : {}),
    ...(differs(before.categoryId, categoryId)
      ? { categoryId: { from: before.categoryId, to: categoryId } }
      : {}),
    ...(languageChanges && language !== undefined
      ? {
          language: { from: before.language, to: language },
          audioLanguage: { from: before.audioLanguage, to: language },
        }
      : {}),
    ...(differs(before.madeForKids, madeForKids)
      ? { madeForKids: { from: before.madeForKids, to: madeForKids } }
      : {}),
    ...(schedule !== undefined && !sameSchedule(from, schedule)
      ? { schedule: { from, to: schedule } }
      : {}),
  };
};

const editsOf = (changes: Changes): VideoEdits => ({
  title: changes.title?.to,
  description: changes.description?.to,
  tags: changes.tags?.to,
  categoryId: changes.categoryId?.to,
  language: changes.language?.to,
  madeForKids: changes.madeForKids?.to,
  schedule: changes.schedule?.to,
});

type ScheduleFlags = Pick<z.infer<typeof UpdateInput>, "privacy" | "publishAt" | "unschedule">;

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

const UpdateInput = VideoMetadata.omit({ privacy: true, madeForKids: true })
  .partial()
  .extend({
    id: VideoIdInput,
    privacy: YoutubePrivacy.optional().describe(
      "Who can watch the Video: public, unlisted or private. On a Scheduled Video, public or unlisted publishes it now and drops the schedule; private keeps the schedule unless --unschedule is passed",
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
  .refine(publishAtStaysPrivate, PUBLISH_AT_STAYS_PRIVATE)
  .refine(({ publishAt, unschedule }) => publishAt === undefined || !unschedule, {
    path: ["unschedule"],
    message: "Pass --publish-at to reschedule or --unschedule to drop the schedule, not both",
  });

const update = defineCommand({
  description:
    "Change a Video's title, description, tags, category, language, privacy, schedule or made-for-kids declaration, keeping every field not passed as it is.",
  input: UpdateInput,
  output: Video,
  positionals: ["id"],
  effect: "write",
  target: "id",
  uses: { videos, publishTime, auth },
  errors: {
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
  plan: async (
    {
      id,
      title,
      description,
      tags,
      category,
      language,
      madeForKids,
      privacy,
      publishAt,
      unschedule,
    },
    ctx,
  ) => {
    ctx.publishTime.check(publishAt);
    const before = await ctx.videos.get(
      id,
      ctx.commandLine(list, { account: ctx.auth.account?.key }),
    );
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
    const changes = changesOf(before, {
      title,
      description,
      tags,
      categoryId: category,
      language,
      madeForKids,
      schedule: outcome.schedule,
    });
    if (Object.keys(changes).length === 0) {
      ctx.log(`Video ${id} already has every value passed, so there is nothing to write.`);
    }
    return { id, changes };
  },
  apply: ({ id, changes }, ctx) =>
    Object.keys(changes).length === 0
      ? ctx.videos.get(id, ctx.commandLine(list, { account: ctx.auth.account?.key }))
      : ctx.videos.replace(id, editsOf(changes)),
});

export const thumbnailSet = defineCommand({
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
  uses: { videos, auth },
  examples: [{ input: { id: "9t4duGG15pE" } }],
  plan: async ({ id }, ctx) => ({
    delete: await ctx.videos.get(id, ctx.commandLine(list, { account: ctx.auth.account?.key })),
  }),
  apply: async ({ delete: video }, ctx) => {
    await ctx.videos.remove(video.id);
    return video;
  },
});

export const videoEditCommands = { update, thumbnail: { set: thumbnailSet }, delete: remove };
