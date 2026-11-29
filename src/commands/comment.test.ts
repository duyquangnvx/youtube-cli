import { expect, onTestFinished, test } from "vitest";

import { cli } from "../cli.ts";
import { COMMENT_THREADS, COMMENTS, commentList, threadList } from "../testing/comments.ts";
import { CHANNELS, channelList, googleError, startGoogle } from "../testing/google.ts";
import { queryOf } from "../testing/requests.ts";
import { ALICE, BOB, signedIn } from "../testing/signed-in.ts";

const VIEWER = "UCviewer00000000000000000";

const threadCalls = (requests: readonly { readonly url: URL }[]) =>
  requests.filter((request) => request.url.pathname.endsWith("/commentThreads"));

const held = (id: string, moderationStatus: "heldForReview" | "likelySpam") => ({
  id,
  channelId: ALICE.id,
  authorChannelId: VIEWER,
  moderationStatus,
});

const viewer = (id: string) => ({ id, channelId: ALICE.id, authorChannelId: VIEWER });

const reply = (id: string, authorChannelId: string, parentId = "Ugx1") => ({
  id: `${parentId}.${id}`,
  authorChannelId,
  parentId,
});

const repliesFrom = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => reply(`r${first + index}`, VIEWER));

test("comment list pages through the Channel's Comments with author, text, time, likes, replies and status published even when YouTube omits it", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Ugx1",
            channelId: ALICE.id,
            videoId: "vid1",
            authorChannelId: VIEWER,
            authorName: "Viewer One",
            text: "Loved chapter 3",
            likeCount: 4,
            moderationStatus: "published",
            publishedAt: "2026-11-20T08:00:00Z",
          },
          { id: "Ugx2", channelId: ALICE.id, authorChannelId: VIEWER },
        ]),
        threadList([
          { id: "Ugx1", channelId: ALICE.id, authorChannelId: VIEWER },
          { id: "Ugx2", channelId: ALICE.id, authorChannelId: VIEWER },
        ]),
      ],
    },
  });

  const first = await cli.run(["comment", "list", "--limit", "1"], fake.options());
  const second = await cli.run(
    ["comment", "list", "--limit", "1", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.exitCode).toBe(0);
  expect(first.data).toEqual([
    {
      id: "Ugx1",
      parentId: null,
      videoId: "vid1",
      author: { name: "Viewer One", channelId: VIEWER },
      text: "Loved chapter 3",
      publishedAt: "2026-11-20T08:00:00Z",
      updatedAt: "2026-11-20T08:00:00Z",
      likeCount: 4,
      status: "published",
      replyCount: 0,
      channelReplied: false,
    },
  ]);
  expect(second.data).toMatchObject([{ id: "Ugx2", status: "published" }]);
  expect(second.next).toBeUndefined();
  const page = {
    part: "snippet,replies",
    allThreadsRelatedToChannelId: ALICE.id,
    maxResults: "100",
    textFormat: "plainText",
  };
  expect(threadCalls(fake.requests).map((request) => queryOf(request.url))).toEqual([page, page]);
});

test("comment list --video lists one Video's Comments", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([{ id: "Ugx2", channelId: ALICE.id, videoId: "vid9", authorChannelId: VIEWER }]),
      ],
    },
  });

  const { exitCode, data, next } = await cli.run(
    ["comment", "list", "--video", "vid9"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject([{ id: "Ugx2", videoId: "vid9" }]);
  expect(next).toBeUndefined();
  expect(queryOf(fake.requests.at(-1)?.url)).toEqual({
    part: "snippet,replies",
    videoId: "vid9",
    maxResults: "100",
    textFormat: "plainText",
  });
});

const onVideo = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({
    ...viewer(`Ugv${first + index}`),
    videoId: "vid9",
  }));

test("comment list --video resumes from its cursor on YouTube's next page of that Video's Comments", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList(onVideo(0, 100), "page2"),
        threadList(onVideo(100, 1)),
      ],
    },
  });

  const first = await cli.run(
    ["comment", "list", "--video", "vid9", "--limit", "100"],
    fake.options(),
  );
  const second = await cli.run(
    ["comment", "list", "--video", "vid9", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.data).toHaveLength(100);
  expect(second.data).toMatchObject([{ id: "Ugv100", videoId: "vid9" }]);
  expect(second.next).toBeUndefined();
  expect(queryOf(threadCalls(fake.requests).at(-1)?.url)).toEqual({
    part: "snippet,replies",
    videoId: "vid9",
    maxResults: "100",
    textFormat: "plainText",
    pageToken: "page2",
  });
});

test("comment list --video on a Video whose Comments are off fails YOUTUBE_FORBIDDEN with Google's reason", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        googleError({
          httpCode: 403,
          reason: "commentsDisabled",
          message: "The video identified by the videoId parameter has disabled comments.",
        }),
      ],
    },
  });

  const { exitCode, error } = await cli.run(["comment", "list", "--video", "vid9"], fake.options());

  expect(exitCode).toBe(5);
  expect(error?.code).toBe("YOUTUBE_FORBIDDEN");
  expect(error?.details).toMatchObject({ httpCode: 403, reason: "commentsDisabled" });
});

test("comment list --held lists the Comments held for review and then those held as likely spam, each with its status", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([held("Held1", "heldForReview")]),
        threadList([held("Junk1", "likelySpam"), held("Junk2", "likelySpam")]),
        threadList([held("Junk1", "likelySpam"), held("Junk2", "likelySpam")]),
      ],
    },
  });

  const first = await cli.run(["comment", "list", "--held", "--limit", "2"], fake.options());
  const second = await cli.run(
    ["comment", "list", "--held", "--limit", "2", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.exitCode).toBe(0);
  expect(first.data).toMatchObject([
    { id: "Held1", status: "heldForReview" },
    { id: "Junk1", status: "likelySpam" },
  ]);
  expect(second.data).toMatchObject([{ id: "Junk2", status: "likelySpam" }]);
  expect(second.next).toBeUndefined();
  expect(threadCalls(fake.requests).map((request) => queryOf(request.url))).toEqual([
    expect.objectContaining({ moderationStatus: "heldForReview", maxResults: "100" }),
    expect.objectContaining({ moderationStatus: "likelySpam", maxResults: "100" }),
    expect.objectContaining({ moderationStatus: "likelySpam", maxResults: "100" }),
  ]);
});

test("comment list --held that fills --limit with the last Comment held for review resumes at those held as likely spam", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Held1",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            moderationStatus: "heldForReview",
          },
        ]),
        threadList([
          {
            id: "Junk1",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            moderationStatus: "likelySpam",
          },
        ]),
      ],
    },
  });

  const first = await cli.run(["comment", "list", "--held", "--limit", "1"], fake.options());
  const second = await cli.run(
    ["comment", "list", "--held", "--limit", "1", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.data).toMatchObject([{ id: "Held1" }]);
  expect(threadCalls(fake.requests)).toHaveLength(2);
  expect(second.data).toMatchObject([{ id: "Junk1", status: "likelySpam" }]);
  expect(second.next).toBeUndefined();
  expect(queryOf(threadCalls(fake.requests).at(-1)?.url)).toMatchObject({
    moderationStatus: "likelySpam",
  });
  expect(queryOf(threadCalls(fake.requests).at(-1)?.url)).not.toHaveProperty("pageToken");
});

test("comment list --held lists a top-level Comment YouTube sends without a status when no reply is known to be held", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([{ id: "Ugx1", channelId: ALICE.id, authorChannelId: VIEWER }]),
        threadList([]),
      ],
    },
  });

  const { data } = await cli.run(["comment", "list", "--held"], fake.options());

  expect(data).toMatchObject([{ id: "Ugx1", parentId: null, status: null }]);
});

test("comment list --held reads a thread's other replies once, for its held replies and whether the Channel replied", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Ugx1",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            moderationStatus: "heldForReview",
            totalReplyCount: 3,
            replies: [reply("r1", VIEWER)],
          },
        ]),
        threadList([]),
      ],
      [`GET ${COMMENTS}`]: [
        commentList([
          reply("r1", VIEWER),
          { ...reply("r2", VIEWER), moderationStatus: "heldForReview" },
          reply("r3", ALICE.id),
        ]),
      ],
    },
  });

  const { data } = await cli.run(["comment", "list", "--held"], fake.options());

  expect(data).toMatchObject([
    { id: "Ugx1", status: "heldForReview", replyCount: 3, channelReplied: true },
    { id: "Ugx1.r2", status: "heldForReview", channelReplied: null },
  ]);
  expect(
    fake.requests.filter((request) => request.url.pathname.endsWith("/comments")),
  ).toHaveLength(1);
});

test("comment list --held never returns more than --limit, and its cursor resumes inside a thread holding several Held Comments", async () => {
  const thread = threadList([
    {
      ...held("Ugx1", "heldForReview"),
      totalReplyCount: 1,
      replies: [{ ...reply("r1", VIEWER), moderationStatus: "heldForReview" }],
    },
  ]);
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${COMMENT_THREADS}`]: [thread, thread, threadList([])] },
  });

  const first = await cli.run(["comment", "list", "--held", "--limit", "1"], fake.options());
  const second = await cli.run(
    ["comment", "list", "--held", "--limit", "1", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.exitCode).toBe(0);
  expect(first.data).toMatchObject([{ id: "Ugx1", status: "heldForReview" }]);
  expect(second.exitCode).toBe(0);
  expect(second.data).toMatchObject([{ id: "Ugx1.r1", status: "heldForReview" }]);
  expect(
    threadCalls(fake.requests).map((request) => [
      request.url.searchParams.get("moderationStatus"),
      request.url.searchParams.get("pageToken"),
    ]),
  ).toEqual([
    ["heldForReview", null],
    ["heldForReview", null],
  ]);
});

test("comment list --held resumed after the thread it stopped inside has left the list skips nothing in the threads after it", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            ...held("Ugx1", "heldForReview"),
            totalReplyCount: 1,
            replies: [{ ...reply("r1", VIEWER), moderationStatus: "heldForReview" }],
          },
        ]),
        threadList([]),
        threadList([held("Junk1", "likelySpam"), held("Junk2", "likelySpam")]),
      ],
    },
  });

  const first = await cli.run(["comment", "list", "--held", "--limit", "1"], fake.options());
  const second = await cli.run(
    ["comment", "list", "--held", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.data).toMatchObject([{ id: "Ugx1" }]);
  expect(second.exitCode).toBe(0);
  expect(second.data).toMatchObject([{ id: "Junk1" }, { id: "Junk2" }]);
});

test("comment list --held lists a held reply, not its published top-level Comment", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Ugx1",
            channelId: ALICE.id,
            videoId: "vid1",
            authorChannelId: VIEWER,
            moderationStatus: "published",
            replies: [
              { ...reply("r1", VIEWER), moderationStatus: "published" },
              { ...reply("r2", VIEWER), moderationStatus: "heldForReview" },
            ],
          },
        ]),
        threadList([]),
      ],
    },
  });

  const { exitCode, data } = await cli.run(["comment", "list", "--held"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual([
    expect.objectContaining({
      id: "Ugx1.r2",
      parentId: "Ugx1",
      videoId: "vid1",
      status: "heldForReview",
      replyCount: null,
      channelReplied: null,
    }),
  ]);
});

test("comment list fails INVALID_CURSOR on a cursor handed out for another --video", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [threadList([viewer("Ugx1"), viewer("Ugx2")])],
    },
  });
  const first = await cli.run(
    ["comment", "list", "--video", "vid1", "--limit", "1"],
    fake.options(),
  );
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["comment", "list", "--video", "vid2", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.next?.cursor).toBeDefined();
  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_CURSOR");
  expect(fake.requests).toHaveLength(sent);
});

test("comment list fails INVALID_CURSOR on a cursor handed out for another Channel", async () => {
  const fake = await signedIn(cli, [ALICE, BOB], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          { id: "Ugx1", channelId: ALICE.id, authorChannelId: VIEWER },
          { id: "Ugx2", channelId: ALICE.id, authorChannelId: VIEWER },
        ]),
      ],
    },
  });
  const first = await cli.run(
    ["comment", "list", "--account", ALICE.id, "--limit", "1"],
    fake.options(),
  );
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["comment", "list", "--account", BOB.id, "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.next?.cursor).toBeDefined();
  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_CURSOR");
  expect(fake.requests).toHaveLength(sent);
});

test("comment list fails INVALID_CURSOR on a cursor it never handed out", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["comment", "list", "--cursor", "not-a-cursor"],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_CURSOR");
  expect(fake.requests).toHaveLength(sent);
});

test("comment list says the Channel replied when one of the replies YouTube embeds is the Channel's", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Ugx1",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            replies: [reply("r1", VIEWER), reply("r2", ALICE.id)],
          },
          {
            id: "Ugx2",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            replies: [reply("r1", VIEWER, "Ugx2")],
          },
        ]),
      ],
    },
  });

  const { data } = await cli.run(["comment", "list"], fake.options());

  expect(data).toMatchObject([
    { id: "Ugx1", replyCount: 2, channelReplied: true },
    { id: "Ugx2", replyCount: 1, channelReplied: false },
  ]);
});

test("comment list reads a thread's other replies when it has more than YouTube embeds, to tell whether the Channel replied", async () => {
  const embedded = repliesFrom(0, 5);
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Ugx1",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            totalReplyCount: 101,
            replies: embedded,
          },
        ]),
      ],
      [`GET ${COMMENTS}`]: [
        commentList(repliesFrom(0, 100), "replies2"),
        commentList([reply("r100", ALICE.id)]),
      ],
    },
  });

  const { data } = await cli.run(["comment", "list"], fake.options());

  expect(data).toMatchObject([{ id: "Ugx1", replyCount: 101, channelReplied: true }]);
  const lookups = fake.requests.filter((request) => request.url.pathname.endsWith("/comments"));
  expect(lookups.map((request) => queryOf(request.url))).toEqual([
    { part: "snippet", parentId: "Ugx1", maxResults: "100", textFormat: "plainText" },
    {
      part: "snippet",
      parentId: "Ugx1",
      maxResults: "100",
      textFormat: "plainText",
      pageToken: "replies2",
    },
  ]);
});

test("comment list --unanswered leaves out the threads the Channel replied to or started", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Ugx1",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            replies: [reply("r1", ALICE.id)],
          },
          {
            id: "Ugx2",
            channelId: ALICE.id,
            authorChannelId: VIEWER,
            replies: [reply("r1", VIEWER, "Ugx2")],
          },
          { id: "Ugx3", channelId: ALICE.id, authorChannelId: ALICE.id },
          { id: "Ugx4", channelId: ALICE.id, authorChannelId: VIEWER },
        ]),
      ],
    },
  });

  const { exitCode, data } = await cli.run(["comment", "list", "--unanswered"], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject([
    { id: "Ugx2", channelReplied: false },
    { id: "Ugx4", channelReplied: false },
  ]);
});

test("comment list --unanswered reads on through full pages until --limit is filled, and its cursor resumes inside the page", async () => {
  const answered = Array.from({ length: 100 }, (_, index) =>
    index % 2 === 0
      ? { ...viewer(`Uga${index}`), replies: [reply("r1", ALICE.id, `Uga${index}`)] }
      : { id: `Uga${index}`, channelId: ALICE.id, authorChannelId: ALICE.id },
  );
  const secondPage = threadList([viewer("Ugx3"), viewer("Ugx4"), viewer("Ugx5")]);
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [threadList(answered, "page2"), secondPage, secondPage],
    },
  });

  const first = await cli.run(["comment", "list", "--unanswered", "--limit", "2"], fake.options());
  const second = await cli.run(
    ["comment", "list", "--unanswered", "--limit", "2", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.exitCode).toBe(0);
  expect(first.data).toMatchObject([{ id: "Ugx3" }, { id: "Ugx4" }]);
  expect(second.data).toMatchObject([{ id: "Ugx5" }]);
  expect(second.next).toBeUndefined();
  expect(
    threadCalls(fake.requests).map((request) => [
      request.url.searchParams.get("maxResults"),
      request.url.searchParams.get("pageToken"),
    ]),
  ).toEqual([
    ["100", null],
    ["100", "page2"],
    ["100", "page2"],
  ]);
});

test("comment list prints each Comment as text on a terminal", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENT_THREADS}`]: [
        threadList([
          {
            id: "Ugx1",
            channelId: ALICE.id,
            videoId: "vid1",
            authorChannelId: VIEWER,
            authorName: "Viewer One",
            text: "Loved chapter 3",
            likeCount: 4,
            publishedAt: "2026-11-20T08:00:00Z",
            replies: [reply("r1", ALICE.id)],
          },
        ]),
      ],
    },
  });

  const { exitCode, stdout } = await cli.run(["comment", "list"], {
    ...fake.options(),
    isTTY: true,
  });

  expect(exitCode).toBe(0);
  expect(stdout).toContain(
    "Viewer One · 2026-11-20T08:00:00Z · 4 likes · 1 replies · the Channel replied\n  Loved chapter 3\n  Ugx1 on Video vid1",
  );
});

test("comment list with a token in YT_TOKEN asks YouTube which Channel the token acts as", async () => {
  const fake = await startGoogle({
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
    [`GET ${COMMENT_THREADS}`]: [threadList([])],
  });
  onTestFinished(fake.dispose);

  const { exitCode, data } = await cli.run(
    ["comment", "list"],
    fake.options({ YT_TOKEN: "ya29.env" }),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual([]);
  expect(queryOf(fake.requests[0]?.url)).toMatchObject({ mine: "true" });
  expect(queryOf(fake.requests[1]?.url)).toMatchObject({ allThreadsRelatedToChannelId: ALICE.id });
});

test("comment list fails CHANNEL_NOT_FOUND when YouTube knows no Channel for the token in YT_TOKEN", async () => {
  const fake = await startGoogle({ [`GET ${CHANNELS}`]: [channelList()] });
  onTestFinished(fake.dispose);

  const { exitCode, error } = await cli.run(
    ["comment", "list"],
    fake.options({ YT_TOKEN: "ya29.env" }),
  );

  expect(exitCode).toBe(3);
  expect(error?.code).toBe("CHANNEL_NOT_FOUND");
});

test("comment replies pages through a Comment's replies with author, text, time and likes", async () => {
  const page = commentList([
    {
      ...reply("r1", VIEWER),
      authorName: "Viewer One",
      text: "Same here",
      likeCount: 2,
      publishedAt: "2026-11-21T09:00:00Z",
    },
    reply("r2", ALICE.id),
  ]);
  const fake = await signedIn(cli, [ALICE], { routes: { [`GET ${COMMENTS}`]: [page, page] } });

  const first = await cli.run(["comment", "replies", "Ugx1", "--limit", "1"], fake.options());
  const cursor = first.next?.cursor ?? "";
  const second = await cli.run(
    ["comment", "replies", "Ugx1", "--limit", "1", "--cursor", cursor],
    fake.options(),
  );

  expect(first.exitCode).toBe(0);
  expect(first.data).toEqual([
    {
      id: "Ugx1.r1",
      parentId: "Ugx1",
      videoId: null,
      author: { name: "Viewer One", channelId: VIEWER },
      text: "Same here",
      publishedAt: "2026-11-21T09:00:00Z",
      updatedAt: "2026-11-21T09:00:00Z",
      likeCount: 2,
      status: null,
    },
  ]);
  expect(first.next?.command).toBe(`yt comment replies Ugx1 --limit 1 --cursor ${cursor}`);
  expect(second.data).toMatchObject([{ id: "Ugx1.r2", author: { channelId: ALICE.id } }]);
  expect(second.next).toBeUndefined();
  const sent = fake.requests.filter((request) => request.url.pathname.endsWith("/comments"));
  expect(sent.map((request) => queryOf(request.url))).toEqual([
    { part: "snippet", parentId: "Ugx1", maxResults: "100", textFormat: "plainText" },
    { part: "snippet", parentId: "Ugx1", maxResults: "100", textFormat: "plainText" },
  ]);
});

test("comment replies fills --limit from as many of YouTube's pages as it takes, and a smaller --limit resumes after the last reply shown", async () => {
  const secondPage = commentList(repliesFrom(100, 100), "replies3");
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENTS}`]: [commentList(repliesFrom(0, 100), "replies2"), secondPage, secondPage],
    },
  });

  const first = await cli.run(["comment", "replies", "Ugx1", "--limit", "102"], fake.options());
  const second = await cli.run(
    ["comment", "replies", "Ugx1", "--limit", "1", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.data).toHaveLength(102);
  expect(first.data).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: "Ugx1.r101" })]),
  );
  expect(second.data).toMatchObject([{ id: "Ugx1.r102" }]);
  const sent = fake.requests.filter((request) => request.url.pathname.endsWith("/comments"));
  expect(
    sent.map((request) => [
      request.url.searchParams.get("maxResults"),
      request.url.searchParams.get("pageToken"),
    ]),
  ).toEqual([
    ["100", null],
    ["100", "replies2"],
    ["100", "replies2"],
  ]);
});

test.each(["not-a-cursor", "replies2"])(
  "comment replies --cursor %s, not one yt handed out, fails INVALID_CURSOR without a request",
  async (cursor) => {
    const fake = await signedIn(cli, [ALICE]);
    const sent = fake.requests.length;

    const { exitCode, error } = await cli.run(
      ["comment", "replies", "Ugx1", "--cursor", cursor],
      fake.options(),
    );

    expect(exitCode).toBe(2);
    expect(error?.code).toBe("INVALID_CURSOR");
    expect(fake.requests).toHaveLength(sent);
  },
);

test("comment replies fails INVALID_CURSOR on a cursor handed out for another Comment", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: { [`GET ${COMMENTS}`]: [commentList([reply("r1", VIEWER), reply("r2", VIEWER)])] },
  });
  const first = await cli.run(["comment", "replies", "Ugx1", "--limit", "1"], fake.options());
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["comment", "replies", "Ugx9", "--cursor", first.next?.cursor ?? ""],
    fake.options(),
  );

  expect(first.next?.cursor).toBeDefined();
  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_CURSOR");
  expect(fake.requests).toHaveLength(sent);
});
