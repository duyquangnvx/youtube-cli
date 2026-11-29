import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { channels } from "../channel.ts";
import { Comment, CommentId, comments, type Verdict } from "../comments.ts";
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

const unchanged = (comment: Comment, to: Verdict, banAuthor: boolean): boolean =>
  comment.status === to && !banAuthor;

const rejectWarning = (comment: Comment): string | undefined => {
  const ask = "Reject it only when the user asked to hide this Comment.";
  if (comment.status === "published")
    return `Comment ${comment.id} is published, so viewers see it now: rejecting hides it from them. ${ask}`;
  if (comment.status === null)
    return `YouTube gives no status for Comment ${comment.id}, so viewers may see it now: rejecting hides it from them. ${ask}`;
  return undefined;
};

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
          "With --reject only: also reject every Comment its author posts on the Channel from now on",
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
    const comment = await ctx.comments.find(id);
    const to: Verdict = publish ? "published" : "rejected";
    const warning = to === "rejected" ? rejectWarning(comment) : undefined;
    if (unchanged(comment, to, banAuthor))
      ctx.log(`Comment ${id} is already ${to}, so there is nothing to write.`);
    else if (warning !== undefined) ctx.log(warning);
    return { comment, to, banAuthor };
  },
  apply: async ({ comment, to, banAuthor }, ctx) => {
    if (!unchanged(comment, to, banAuthor))
      await ctx.comments.moderate(comment.id, { to, banAuthor });
    return { ...comment, status: to };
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
  uses: { comments, channels },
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
    if (comment.author.channelId !== channelId)
      throw ctx.fail(
        "COMMENT_NOT_OWN",
        `Comment ${id} is not the Channel's: only the Channel's own Comments can be deleted.`,
        {
          details: { id },
          hint: "To hide it from viewers, reject it instead.",
          run: { command: moderate, input: { comment: id, reject: true } },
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
