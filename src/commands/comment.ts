import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { Comment, CommentId, comments, ListedComment } from "../comments.ts";
import { VideoId } from "../videos.ts";
import { pageOut } from "./page-out.ts";

const DEFAULT_LIMIT = 20;

export const commentText = (comment: Comment, facts: readonly string[] = []): string =>
  [
    [
      comment.author.name,
      comment.publishedAt,
      `${comment.likeCount} likes`,
      ...facts,
      ...(comment.status === null || comment.status === "published" ? [] : [comment.status]),
    ].join(" · "),
    ...comment.text.split("\n").map((line) => `  ${line}`),
    `  ${comment.id}${comment.videoId === null ? "" : ` on Video ${comment.videoId}`}`,
  ].join("\n");

const threadFacts = ({ replyCount, channelReplied }: ListedComment): readonly string[] => [
  ...(replyCount === null ? [] : [`${replyCount} replies`]),
  ...(channelReplied === null ? [] : [channelReplied ? "the Channel replied" : "not answered"]),
];

const list = defineCommand({
  description:
    "List the Channel's Comments, or one Video's, newest first, with author, text, time, likes, replies and whether the Channel replied.",
  input: z.object({
    video: VideoId.optional().describe(
      "A Video id: list only this Video's Comments instead of the whole Channel's",
    ),
    held: z
      .boolean()
      .default(false)
      .describe(
        "List Held Comments instead, replies included: those held for review, then those held as likely spam",
      ),
    unanswered: z
      .boolean()
      .default(false)
      .describe("Leave out the Comments the Channel wrote or has replied to"),
  }),
  output: z.array(ListedComment),
  list: { limit: DEFAULT_LIMIT },
  uses: { comments },
  examples: [
    { description: "The Channel's newest Comments", input: {} },
    { description: "Held Comments on one Video", input: { video: "dQw4w9WgXcQ", held: true } },
    { description: "Comments still waiting for an answer", input: { unanswered: true } },
  ],
  run: async ({ video, held, unanswered, limit, cursor }, ctx) => {
    return pageOut(
      ctx,
      await ctx.comments.threads({ videoId: video, held, unanswered }, { limit, cursor }),
    );
  },
  render: (listed) =>
    listed.length === 0
      ? "No Comments."
      : listed.map((comment) => commentText(comment, threadFacts(comment))).join("\n\n"),
});

const replies = defineCommand({
  description:
    "List the replies to a top-level Comment, with author, text, time and likes, to answer it in context.",
  input: z.object({
    comment: CommentId.describe("The top-level Comment's id, from comment list"),
  }),
  positionals: ["comment"],
  output: z.array(Comment),
  list: { limit: DEFAULT_LIMIT },
  uses: { comments },
  examples: [{ input: { comment: "UgzQ8f2xYk1example" } }],
  run: async ({ comment, limit, cursor }, ctx) => {
    return pageOut(ctx, await ctx.comments.replies(comment, { limit, cursor }));
  },
  render: (listed) =>
    listed.length === 0 ? "No replies." : listed.map((reply) => commentText(reply)).join("\n\n"),
});

export const commentCommands = { list, replies };
