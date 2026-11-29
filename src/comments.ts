import { defineResource } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { channels } from "./channels.ts";
import {
  cursorCodec,
  INVALID_CURSOR_HINT,
  INVALID_CURSOR_MESSAGE,
  invalidCursorError,
} from "./cursor.ts";
import { youtube, youtubeErrors, type WalkedPage, type Youtube } from "./youtube.ts";
import type { ListedPage, PageRequest } from "./page.ts";
import { VideoId } from "./videos.ts";

const PAGE_SIZE_MAX = 100;
const THREAD_CHECKS_AT_ONCE = 5;

const ModerationStatus = z.enum(["published", "heldForReview", "likelySpam", "rejected"]);
export type ModerationStatus = z.infer<typeof ModerationStatus>;
type HeldStatus = Extract<ModerationStatus, "heldForReview" | "likelySpam">;
type ListedStatus = HeldStatus | "published";

const HELD: readonly [HeldStatus, ...HeldStatus[]] = ["heldForReview", "likelySpam"];
const PUBLISHED: readonly [ListedStatus] = ["published"];

export const CommentId = z.string().min(1).brand<"CommentId">();
export type CommentId = z.infer<typeof CommentId>;

const CommentResource = z.object({
  id: CommentId,
  snippet: z.object({
    videoId: VideoId.optional(),
    parentId: CommentId.optional(),
    authorDisplayName: z.string(),
    authorChannelId: z.object({ value: z.string() }).optional(),
    textDisplay: z.string(),
    likeCount: z.number().int().nonnegative(),
    moderationStatus: ModerationStatus.optional(),
    publishedAt: z.string(),
    updatedAt: z.string(),
  }),
});
type CommentResource = z.infer<typeof CommentResource>;

const ThreadResource = z.object({
  id: CommentId,
  snippet: z.object({
    videoId: VideoId.optional(),
    topLevelComment: CommentResource,
    totalReplyCount: z.number().int().nonnegative(),
  }),
  replies: z.object({ comments: z.array(CommentResource) }).optional(),
});
type ThreadResource = z.infer<typeof ThreadResource>;

const Cursor = z.object({
  channelId: z.string(),
  video: z.string().nullable(),
  held: z.boolean(),
  unanswered: z.boolean(),
  status: z.enum(["published", ...HELD]),
  page: z.string().nullable(),
  inside: z.object({ thread: CommentId, shown: z.number().int().positive() }).nullable(),
});
type Inside = z.infer<typeof Cursor>["inside"];

const cursors = cursorCodec(Cursor);

export const Comment = z.object({
  id: CommentId.describe("The Comment id; a top-level Comment's id is also its thread's"),
  parentId: CommentId.nullable().describe(
    "The Comment this one replies to; null for a top-level Comment",
  ),
  videoId: z
    .string()
    .nullable()
    .describe("The Video the Comment is under; null when YouTube omits it"),
  author: z.object({
    name: z.string().describe("The author's display name"),
    channelId: z
      .string()
      .nullable()
      .describe("The author's Channel id, UC…; null when YouTube does not give one"),
  }),
  text: z.string().describe("The Comment's text, as plain text"),
  publishedAt: z.string().describe("When the Comment was posted, ISO 8601"),
  updatedAt: z.string().describe("When the Comment was last edited, ISO 8601"),
  likeCount: z.number().int().nonnegative().describe("Likes on the Comment"),
  status: ModerationStatus.nullable().describe(
    "published; heldForReview or likelySpam, both Held Comments; or rejected. null when YouTube does not say",
  ),
});
export type Comment = z.infer<typeof Comment>;

export const ListedComment = Comment.extend({
  replyCount: z
    .number()
    .int()
    .nonnegative()
    .nullable()
    .describe("Replies to the Comment; null for a reply"),
  channelReplied: z
    .boolean()
    .nullable()
    .describe(
      "Whether the Channel has replied to the Comment, checked against every reply; null for a reply",
    ),
});
export type ListedComment = z.infer<typeof ListedComment>;

interface ThreadQuery {
  readonly videoId: VideoId | undefined;
  readonly held: boolean;
  readonly unanswered: boolean;
}

export type Moderation =
  | { readonly to: "published" }
  | { readonly to: "rejected"; readonly banAuthor: boolean };

export interface Comments {
  readonly threads: (query: ThreadQuery, page: PageRequest) => Promise<ListedPage<ListedComment>>;
  readonly replies: (commentId: CommentId, page: PageRequest) => Promise<ListedPage<Comment>>;
  readonly find: (id: CommentId) => Promise<Comment>;
  readonly reply: (parentId: CommentId, text: string) => Promise<Comment>;
  readonly moderate: (id: CommentId, moderation: Moderation) => Promise<void>;
  readonly remove: (id: CommentId) => Promise<void>;
}

interface Replies {
  readonly replies: readonly Comment[];
  readonly channelReplied: boolean;
}

export const isByChannel = (channelId: string, comment: Comment): boolean =>
  comment.author.channelId === channelId;

const commentOf = ({ id, snippet }: CommentResource): Comment => ({
  id,
  parentId: snippet.parentId ?? null,
  videoId: snippet.videoId ?? null,
  author: { name: snippet.authorDisplayName, channelId: snippet.authorChannelId?.value ?? null },
  text: snippet.textDisplay,
  publishedAt: snippet.publishedAt,
  updatedAt: snippet.updatedAt,
  likeCount: snippet.likeCount,
  status: snippet.moderationStatus ?? null,
});

const repliesTo = (parentId: CommentId) =>
  ({ path: "/comments", query: { part: "snippet", parentId, textFormat: "plainText" } }) as const;

const repliesOf = async (
  api: Youtube,
  channelId: string,
  thread: ThreadResource,
  readAll: boolean,
): Promise<Replies> => {
  const embedded = (thread.replies?.comments ?? []).map(commentOf);
  const repliedIn = (replies: readonly Comment[]): boolean =>
    replies.some((reply) => isByChannel(channelId, reply));
  const complete = embedded.length >= thread.snippet.totalReplyCount;
  if (complete || (!readAll && repliedIn(embedded)))
    return { replies: embedded, channelReplied: repliedIn(embedded) };
  const read = new Map(embedded.map((reply) => [reply.id, reply]));
  for await (const page of api.pages(repliesTo(thread.id), CommentResource, undefined, {
    pageSize: PAGE_SIZE_MAX,
    scope: `replies:${thread.id}`,
  })) {
    for (const reply of page.items.map(commentOf))
      read.set(reply.id, { ...reply, status: reply.status ?? read.get(reply.id)?.status ?? null });
    if (!readAll && repliedIn([...read.values()])) break;
  }
  const replies = [...read.values()];
  return { replies, channelReplied: repliedIn(replies) };
};

const listedOf = async (
  api: Youtube,
  channelId: string,
  { unanswered }: ThreadQuery,
  thread: ThreadResource,
  status: ListedStatus,
): Promise<readonly ListedComment[]> => {
  const top = commentOf(thread.snippet.topLevelComment);
  const videoId = top.videoId ?? thread.snippet.videoId ?? null;
  const { replies, channelReplied } = await repliesOf(
    api,
    channelId,
    thread,
    status !== "published",
  );
  const asThread = (comment: Comment): ListedComment => ({
    ...comment,
    videoId,
    replyCount: thread.snippet.totalReplyCount,
    channelReplied,
  });
  const listed: readonly ListedComment[] =
    status === "published"
      ? [asThread({ ...top, status: top.status ?? "published" })]
      : (() => {
          const held = replies.filter((reply) => reply.status === status);
          const topIsHeld = top.status === status || (top.status === null && held.length === 0);
          return [
            ...(topIsHeld ? [asThread(top)] : []),
            ...held.map((reply) => ({
              ...reply,
              videoId: reply.videoId ?? videoId,
              replyCount: null,
              channelReplied: null,
            })),
          ];
        })();
  return unanswered
    ? listed.filter(
        (comment) => comment.channelReplied !== true && !isByChannel(channelId, comment),
      )
    : listed;
};

const inChunks = <T>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) =>
    items.slice(index * size, (index + 1) * size),
  );

const CommentLookup = z.object({ items: z.array(CommentResource).default([]) });

export const comments = defineResource({
  uses: { youtube, channels },
  errors: { ...invalidCursorError, YOUTUBE_NOT_FOUND: youtubeErrors.YOUTUBE_NOT_FOUND },
  create: (ctx): Comments => ({
    threads: async (query, { limit, cursor }) => {
      const channelId = await ctx.channels.myId();
      const flags = {
        channelId,
        video: query.videoId ?? null,
        held: query.held,
        unanswered: query.unanswered,
      };
      const statuses = query.held ? HELD : PUBLISHED;
      const start =
        cursor === undefined
          ? { ...flags, status: statuses[0], page: null, inside: null }
          : cursors.decode(cursor);
      if (
        start === undefined ||
        start.channelId !== flags.channelId ||
        start.video !== flags.video ||
        start.held !== flags.held ||
        start.unanswered !== flags.unanswered ||
        !statuses.some((status) => status === start.status)
      )
        throw ctx.fail("INVALID_CURSOR", INVALID_CURSOR_MESSAGE, { hint: INVALID_CURSOR_HINT });
      const filter =
        query.videoId === undefined
          ? { allThreadsRelatedToChannelId: channelId }
          : { videoId: query.videoId };
      const remaining = statuses.slice(statuses.findIndex((status) => status === start.status));
      const items: ListedComment[] = [];
      const resume = (
        index: number,
        page: WalkedPage<ThreadResource>,
        consumed: number,
        inside: Inside,
      ): string | undefined => {
        const status = remaining[index];
        const next = remaining[index + 1];
        const pageCursor = page.resumeAfter(consumed);
        if (status !== undefined && pageCursor !== undefined)
          return cursors.encode({ ...flags, status, page: pageCursor, inside });
        return next === undefined
          ? undefined
          : cursors.encode({ ...flags, status: next, page: null, inside: null });
      };
      let resumedInside = start.inside;
      for (const [index, status] of remaining.entries()) {
        const walk = ctx.youtube.pages(
          {
            path: "/commentThreads",
            query: {
              part: "snippet,replies",
              ...filter,
              ...(status === "published" ? {} : { moderationStatus: status }),
              textFormat: "plainText",
            },
          },
          ThreadResource,
          index === 0 ? (start.page ?? undefined) : undefined,
          { pageSize: PAGE_SIZE_MAX, scope: `threads:${status}` },
        );
        for await (const page of walk) {
          let consumed = 0;
          const atOnce = Math.min(THREAD_CHECKS_AT_ONCE, limit);
          for (const chunk of inChunks(page.items, atOnce)) {
            const listed = await Promise.all(
              chunk.map(async (thread) => ({
                thread: thread.id,
                entries: await listedOf(ctx.youtube, channelId, query, thread, status),
              })),
            );
            for (const { thread, entries } of listed) {
              const shown = resumedInside?.thread === thread ? resumedInside.shown : 0;
              resumedInside = null;
              const fresh = entries.slice(shown);
              const taken = fresh.slice(0, limit - items.length);
              items.push(...taken);
              if (taken.length < fresh.length) {
                const inside = { thread, shown: shown + taken.length };
                return { items, cursor: resume(index, page, consumed, inside) };
              }
              consumed += 1;
              if (items.length >= limit)
                return { items, cursor: resume(index, page, consumed, null) };
            }
          }
        }
      }
      return { items, cursor: undefined };
    },
    replies: async (commentId, page) => {
      const listed = await ctx.youtube.list(repliesTo(commentId), CommentResource, page, {
        pageSize: PAGE_SIZE_MAX,
        scope: `replies:${commentId}`,
      });
      return { items: listed.items.map(commentOf), cursor: listed.cursor };
    },
    find: async (id) => {
      const { items } = await ctx.youtube.get(
        { path: "/comments", query: { part: "snippet", id, textFormat: "plainText" } },
        CommentLookup,
      );
      const [found] = items;
      if (found === undefined)
        throw ctx.fail("YOUTUBE_NOT_FOUND", `YouTube has no Comment with id ${id}.`, {
          details: { id },
          hint: "Check the id against yt comment list or yt comment replies: the Comment was deleted, or it is not the Channel's to see.",
        });
      return commentOf(found);
    },
    reply: async (parentId, text) =>
      commentOf(
        await ctx.youtube.post(
          { path: "/comments", query: { part: "snippet" } },
          { snippet: { parentId, textOriginal: text } },
          CommentResource,
        ),
      ),
    moderate: (id, moderation) =>
      ctx.youtube.postNoContent({
        path: "/comments/setModerationStatus",
        query: {
          id,
          moderationStatus: moderation.to,
          ...(moderation.to === "rejected" && moderation.banAuthor ? { banAuthor: "true" } : {}),
        },
      }),
    remove: (id) => ctx.youtube.delete({ path: "/comments", query: { id } }),
  }),
});
