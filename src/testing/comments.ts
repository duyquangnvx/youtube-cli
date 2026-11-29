import type { ModerationStatus } from "../comments.ts";

import type { GoogleAnswer } from "./google.ts";

export const COMMENT_THREADS = "https://www.googleapis.com/youtube/v3/commentThreads";
export const COMMENTS = "https://www.googleapis.com/youtube/v3/comments";

export interface CommentFixture {
  readonly id: string;
  readonly authorChannelId: string;
  readonly authorName?: string;
  readonly text?: string;
  readonly videoId?: string;
  readonly parentId?: string;
  readonly likeCount?: number;
  readonly moderationStatus?: ModerationStatus;
  readonly publishedAt?: string;
}

export interface ThreadFixture extends CommentFixture {
  readonly channelId: string;
  readonly totalReplyCount?: number;
  readonly replies?: readonly CommentFixture[];
}

const commentResource = ({
  id,
  authorChannelId,
  authorName = `Viewer ${authorChannelId}`,
  text = `Text of ${id}`,
  videoId,
  parentId,
  likeCount = 0,
  moderationStatus,
  publishedAt = "2026-11-20T08:00:00Z",
}: CommentFixture): Readonly<Record<string, unknown>> => ({
  kind: "youtube#comment",
  etag: `etag-${id}`,
  id,
  snippet: {
    ...(videoId === undefined ? {} : { videoId }),
    textDisplay: text,
    textOriginal: text,
    ...(parentId === undefined ? {} : { parentId }),
    authorDisplayName: authorName,
    authorProfileImageUrl: "https://yt3.ggpht.com/a/default.jpg",
    authorChannelUrl: `http://www.youtube.com/channel/${authorChannelId}`,
    authorChannelId: { value: authorChannelId },
    canRate: true,
    viewerRating: "none",
    likeCount,
    ...(moderationStatus === undefined ? {} : { moderationStatus }),
    publishedAt,
    updatedAt: publishedAt,
  },
});

const threadResource = ({
  channelId,
  totalReplyCount,
  replies = [],
  ...comment
}: ThreadFixture): Readonly<Record<string, unknown>> => ({
  kind: "youtube#commentThread",
  etag: `etag-thread-${comment.id}`,
  id: comment.id,
  snippet: {
    channelId,
    ...(comment.videoId === undefined ? {} : { videoId: comment.videoId }),
    topLevelComment: commentResource(comment),
    canReply: true,
    totalReplyCount: totalReplyCount ?? replies.length,
    isPublic: true,
  },
  ...(replies.length === 0
    ? {}
    : { replies: { comments: replies.map((reply) => commentResource(reply)) } }),
});

export const threadList = (
  threads: readonly ThreadFixture[],
  nextPageToken?: string,
): GoogleAnswer => ({
  body: {
    kind: "youtube#commentThreadListResponse",
    ...(nextPageToken === undefined ? {} : { nextPageToken }),
    pageInfo: { totalResults: threads.length, resultsPerPage: 20 },
    items: threads.map(threadResource),
  },
});

export const commentList = (
  comments: readonly CommentFixture[],
  nextPageToken?: string,
): GoogleAnswer => ({
  body: {
    kind: "youtube#commentListResponse",
    ...(nextPageToken === undefined ? {} : { nextPageToken }),
    pageInfo: { totalResults: comments.length, resultsPerPage: 20 },
    items: comments.map(commentResource),
  },
});

export const SET_MODERATION_STATUS = `${COMMENTS}/setModerationStatus`;

export const commentAnswer = (comment: CommentFixture): GoogleAnswer => ({
  body: commentResource(comment),
});
