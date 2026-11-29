import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "../auth.ts";
import { channels } from "../channels.ts";
import { Comment, CommentId, comments, isByChannel, type Moderation } from "../comments.ts";
import { commentText } from "./comment.ts";

const EXAMPLE_ID = "UgzQ8f2xYk1example";

const CommentInput = CommentId.describe(
  "The Comment's id, from yt comment list or yt comment replies",
);

const reply = defineCommand({
  description:
    "Reply to a Comment as the Channel; a reply to a reply goes into its thread, under the top-level Comment.",
  input: z.object({
    comment: CommentInput,
    text: z.string().min(1).describe("The reply's text"),
  }),
  output: Comment,
  positionals: ["comment", "text"],
  effect: "write",
  target: "comment",
  uses: { comments },
  examples: [{ input: { comment: EXAMPLE_ID, text: "Thank you for listening!" } }],
  plan: async ({ comment, text }, ctx) => ({ replyTo: await ctx.comments.find(comment), text }),
  apply: ({ replyTo, text }, ctx) => ctx.comments.reply(replyTo.parentId ?? replyTo.id, text),
  render: (posted) => commentText(posted),
});

const moderate = defineCommand({
  description:
    "Publish a Held Comment, or reject a Comment to hide it and its replies from viewers, optionally banning its author.",
  input: z
    .object({
      comment: CommentInput,
      publish: z.boolean().default(false).describe("Publish the Comment, clearing it for viewers"),
      reject: z
        .boolean()
        .default(false)
        .describe("Reject the Comment: viewers no longer see it or its replies"),
      banAuthor: z
        .boolean()
        .default(false)
        .describe(
          "With --reject only: also reject every Comment its author posts on the Channel from now on; yt cannot lift a ban",
        ),
    })
    .refine(({ publish, reject }) => publish !== reject, {
      message: "Pass exactly one of --publish or --reject",
    })
    .refine(({ reject, banAuthor }) => reject || !banAuthor, {
      message: "--ban-author goes only with --reject",
      path: ["banAuthor"],
    }),
  output: Comment,
  positionals: ["comment"],
  effect: "write",
  target: "comment",
  uses: { comments },
  examples: [
    { description: "Clear a Held Comment", input: { comment: EXAMPLE_ID, publish: true } },
    {
      description: "Hide a spam Comment and ban its author",
      input: { comment: EXAMPLE_ID, reject: true, banAuthor: true },
    },
  ],
  plan: async ({ comment: id, publish, banAuthor }, ctx) => {
    const moderation: Moderation = publish ? { to: "published" } : { to: "rejected", banAuthor };
    return { comment: await ctx.comments.find(id), moderation };
  },
  apply: async ({ comment, moderation }, ctx) => {
    await ctx.comments.moderate(comment.id, moderation);
    return { ...comment, status: moderation.to };
  },
  render: (moderated) => commentText(moderated),
});

const remove = defineCommand({
  description:
    "Delete one of the Channel's own Comments for good. Needs --confirm with the Comment id; to hide a viewer's Comment, use comment moderate --reject.",
  input: z.object({ comment: CommentInput }),
  output: Comment,
  positionals: ["comment"],
  effect: "destructive",
  target: "comment",
  uses: { comments, channels, auth },
  errors: {
    COMMENT_NOT_OWN: {
      exit: "permission",
      description:
        "The Comment is not the Channel's: only the Channel's own Comments can be deleted; hide it with comment moderate --reject.",
    },
  },
  examples: [{ input: { comment: EXAMPLE_ID } }],
  plan: async ({ comment: id }, ctx) => {
    const [comment, channelId] = await Promise.all([ctx.comments.find(id), ctx.channels.myId()]);
    if (!isByChannel(channelId, comment))
      throw ctx.fail(
        "COMMENT_NOT_OWN",
        `Comment ${id} is not the Channel's: only the Channel's own Comments can be deleted.`,
        {
          details: { id },
          hint: `To hide it from viewers, reject it instead. Run: ${ctx.commandLine(moderate, { comment: id, reject: true, account: ctx.auth.account?.key })}`,
        },
      );
    return { delete: comment };
  },
  apply: async ({ delete: comment }, ctx) => {
    await ctx.comments.remove(comment.id);
    return comment;
  },
  render: (deleted) => commentText(deleted),
});

export const commentWriteCommands = { reply, moderate, delete: remove };
