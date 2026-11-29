import { expect, onTestFinished, test } from "vitest";

import { cli } from "../cli.ts";
import { argvOf, runLineOf } from "../testing/command-line.ts";
import {
  COMMENTS,
  commentAnswer,
  commentList,
  SET_MODERATION_STATUS,
  type CommentFixture,
} from "../testing/comments.ts";
import {
  CHANNELS,
  channelList,
  googleError,
  startGoogle,
  type GoogleAnswer,
} from "../testing/google.ts";
import { bodyOf, queryOf, routeOf } from "../testing/requests.ts";
import { ALICE, BOB, signedIn } from "../testing/signed-in.ts";

const VIEWER = "UCviewer00000000000000000";

const VIEWERS: CommentFixture = {
  id: "Ugx1",
  authorChannelId: VIEWER,
  authorName: "Viewer One",
  text: "Loved chapter 3",
  videoId: "vid1",
};

const OWN: CommentFixture = {
  id: "Ugx1.own",
  authorChannelId: ALICE.id,
  authorName: ALICE.handle,
  text: "Thanks for listening",
  videoId: "vid1",
  parentId: "Ugx1",
};

const lookup = (comment: CommentFixture | undefined): GoogleAnswer =>
  commentList(comment === undefined ? [] : [comment]);

const LOOKUP_QUERY = { part: "snippet", textFormat: "plainText" } as const;

const writes = (requests: readonly { readonly method: string; readonly url: URL }[]) =>
  requests.filter((request) => request.method !== "GET" && request.url.href.startsWith(COMMENTS));

test("comment reply posts the text as a reply to the Comment and prints the new reply", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENTS}`]: [lookup(VIEWERS)],
      [`POST ${COMMENTS}`]: [commentAnswer({ ...OWN, id: "Ugx1.new", text: "Thank you!" })],
    },
  });

  const { exitCode, data } = await cli.run(
    ["comment", "reply", "Ugx1", "Thank you!", "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    id: "Ugx1.new",
    parentId: "Ugx1",
    author: { channelId: ALICE.id },
    text: "Thank you!",
  });
  const [find, post] = fake.requests.slice(-2);
  expect(queryOf(find?.url)).toEqual({ ...LOOKUP_QUERY, id: "Ugx1" });
  expect(routeOf(post)).toBe(`POST ${COMMENTS}`);
  expect(queryOf(post?.url)).toEqual({ part: "snippet" });
  expect(bodyOf(post)).toEqual({ snippet: { parentId: "Ugx1", textOriginal: "Thank you!" } });
});

test("comment reply to a reply posts in its thread, under the top-level Comment", async () => {
  const viewersReply = { ...VIEWERS, id: "Ugx1.r1", parentId: "Ugx1" };
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENTS}`]: [lookup(viewersReply)],
      [`POST ${COMMENTS}`]: [commentAnswer({ ...OWN, id: "Ugx1.new" })],
    },
  });

  const { exitCode } = await cli.run(
    ["comment", "reply", "Ugx1.r1", "Agreed", "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(bodyOf(fake.requests.at(-1))).toEqual({
    snippet: { parentId: "Ugx1", textOriginal: "Agreed" },
  });
});

test("comment reply --dry-run shows the Comment answered and the text, and sends no write", async () => {
  const fake = await signedIn(cli, [ALICE], { routes: { [`GET ${COMMENTS}`]: [lookup(VIEWERS)] } });

  const { exitCode, data, dryRun } = await cli.run(
    ["comment", "reply", "Ugx1", "Thank you!", "--account", ALICE.handle, "--dry-run"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    replyTo: {
      id: "Ugx1",
      parentId: null,
      videoId: "vid1",
      author: { name: "Viewer One", channelId: VIEWER },
      text: "Loved chapter 3",
      publishedAt: "2026-11-20T08:00:00Z",
      updatedAt: "2026-11-20T08:00:00Z",
      likeCount: 0,
      status: null,
    },
    text: "Thank you!",
  });
  expect(dryRun?.command).toContain("yt comment reply");
  expect(writes(fake.requests)).toEqual([]);
});

test.each([
  ["--publish", [], { moderationStatus: "published" }, "published"],
  ["--reject", [], { moderationStatus: "rejected" }, "rejected"],
  ["--reject", ["--ban-author"], { moderationStatus: "rejected", banAuthor: "true" }, "rejected"],
])(
  "comment moderate %s %s sets the Comment's moderation status and prints it with the new status",
  async (flag, more, query, status) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: {
        [`GET ${COMMENTS}`]: [lookup(VIEWERS)],
        [`POST ${SET_MODERATION_STATUS}`]: [{ httpCode: 204 }],
      },
    });

    const { exitCode, data } = await cli.run(
      ["comment", "moderate", "Ugx1", flag, ...more, "--account", ALICE.handle],
      fake.options(),
    );

    expect(exitCode).toBe(0);
    expect(data).toMatchObject({ id: "Ugx1", text: "Loved chapter 3", status });
    const post = fake.requests.at(-1);
    expect(routeOf(post)).toBe(`POST ${SET_MODERATION_STATUS}`);
    expect(queryOf(post?.url)).toEqual({ id: "Ugx1", ...query });
    expect(post?.body).toBeUndefined();
  },
);

test.each([
  ["--ban-author without --reject", ["--publish", "--ban-author"]],
  ["--ban-author alone", ["--ban-author"]],
  ["neither --publish nor --reject", []],
  ["both --publish and --reject", ["--publish", "--reject"]],
])("comment moderate with %s fails INVALID_INPUT without a request", async (_case, flags) => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["comment", "moderate", "Ugx1", ...flags, "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("INVALID_INPUT");
  expect(fake.requests).toHaveLength(sent);
});

test("comment moderate --dry-run shows the Comment and the moderation it would get, and sends no write", async () => {
  const fake = await signedIn(cli, [ALICE], { routes: { [`GET ${COMMENTS}`]: [lookup(VIEWERS)] } });

  const { exitCode, data, dryRun } = await cli.run(
    [
      "comment",
      "moderate",
      "Ugx1",
      "--reject",
      "--ban-author",
      "--account",
      ALICE.handle,
      "--dry-run",
    ],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    comment: { id: "Ugx1", author: { channelId: VIEWER } },
    moderation: { to: "rejected", banAuthor: true },
  });
  expect(dryRun?.command).toContain("--reject --ban-author");
  expect(writes(fake.requests)).toEqual([]);
});

test("comment delete --confirm deletes the Channel's own Comment and prints it", async () => {
  const fake = await signedIn(cli, [ALICE], {
    routes: {
      [`GET ${COMMENTS}`]: [lookup(OWN)],
      [`DELETE ${COMMENTS}`]: [{ httpCode: 204 }],
    },
  });

  const { exitCode, data } = await cli.run(
    ["comment", "delete", OWN.id, "--confirm", OWN.id, "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ id: OWN.id, text: "Thanks for listening" });
  const deleted = fake.requests.at(-1);
  expect(routeOf(deleted)).toBe(`DELETE ${COMMENTS}`);
  expect(queryOf(deleted?.url)).toEqual({ id: OWN.id });
});

test("comment delete of a viewer's Comment fails COMMENT_NOT_OWN pointing to moderate --reject, and deletes nothing", async () => {
  const fake = await signedIn(cli, [ALICE], { routes: { [`GET ${COMMENTS}`]: [lookup(VIEWERS)] } });

  const { exitCode, error } = await cli.run(
    ["comment", "delete", "Ugx1", "--confirm", "Ugx1", "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(5);
  expect(error?.code).toBe("COMMENT_NOT_OWN");
  expect(error?.message).toContain("only the Channel's own Comments can be deleted");
  expect(error?.hint).toContain("yt comment moderate Ugx1 --reject");
  expect(writes(fake.requests)).toEqual([]);
});

test("with two Channels signed in, COMMENT_NOT_OWN's moderate line names the delete's --account, and runs as a dry run", async () => {
  const fake = await signedIn(cli, [ALICE, BOB], {
    routes: { [`GET ${COMMENTS}`]: [lookup(VIEWERS), lookup(VIEWERS)] },
  });

  const { error } = await cli.run(
    ["comment", "delete", "Ugx1", "--confirm", "Ugx1", "--account", BOB.handle],
    fake.options(),
  );

  const line = runLineOf(error?.hint);
  expect(line).toBe(`yt comment moderate Ugx1 --reject --account ${BOB.id}`);
  const moderate = await cli.run([...argvOf(line), "--dry-run"], fake.options());
  expect(moderate.error).toBeUndefined();
  expect(moderate.exitCode).toBe(0);
});

test("with YT_TOKEN set, COMMENT_NOT_OWN's moderate line leaves --account out", async () => {
  const fake = await startGoogle({
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
    [`GET ${COMMENTS}`]: [lookup(VIEWERS)],
  });
  onTestFinished(fake.dispose);

  const { error } = await cli.run(
    ["comment", "delete", "Ugx1", "--confirm", "Ugx1"],
    fake.options({ YT_TOKEN: "ya29.env" }),
  );

  expect(error?.code).toBe("COMMENT_NOT_OWN");
  expect(runLineOf(error?.hint)).toBe("yt comment moderate Ugx1 --reject");
});

test("comment delete --dry-run shows the Comment it would delete and sends no write", async () => {
  const fake = await signedIn(cli, [ALICE], { routes: { [`GET ${COMMENTS}`]: [lookup(OWN)] } });

  const { exitCode, data, dryRun } = await cli.run(
    ["comment", "delete", OWN.id, "--account", ALICE.handle, "--dry-run"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({ delete: { id: OWN.id, author: { channelId: ALICE.id } } });
  expect(dryRun?.command).toContain(`--confirm ${OWN.id}`);
  expect(writes(fake.requests)).toEqual([]);
});

test("comment delete without --confirm fails CONFIRMATION_REQUIRED without a request", async () => {
  const fake = await signedIn(cli, [ALICE]);
  const sent = fake.requests.length;

  const { exitCode, error } = await cli.run(
    ["comment", "delete", OWN.id, "--account", ALICE.handle],
    fake.options(),
  );

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("CONFIRMATION_REQUIRED");
  expect(fake.requests).toHaveLength(sent);
});

test.each([
  ["reply", ["Thanks"]],
  ["moderate", ["--publish"]],
  ["delete", ["--confirm", "Uggone"]],
])(
  "comment %s of a Comment YouTube does not know fails YOUTUBE_NOT_FOUND and writes nothing",
  async (verb, flags) => {
    const fake = await signedIn(cli, [ALICE], {
      routes: { [`GET ${COMMENTS}`]: [lookup(undefined)] },
    });

    const { exitCode, error } = await cli.run(
      ["comment", verb, "Uggone", ...flags, "--account", ALICE.handle],
      fake.options(),
    );

    expect(exitCode).toBe(3);
    expect(error?.code).toBe("YOUTUBE_NOT_FOUND");
    expect(error?.message).toContain("Uggone");
    expect(error?.hint).toContain("yt comment list");
    expect(writes(fake.requests)).toEqual([]);
  },
);

test.each([
  ["reply", "commentTextTooLong", "YOUTUBE_INVALID_VALUE", "POST", COMMENTS, ["Thanks"], 400, 2],
  ["reply", "invalidCustomEmoji", "YOUTUBE_INVALID_VALUE", "POST", COMMENTS, ["Thanks"], 400, 2],
  ["reply", "operationNotSupported", "YOUTUBE_FORBIDDEN", "POST", COMMENTS, ["Thanks"], 400, 5],
  ["reply", "parentCommentIsPrivate", "YOUTUBE_FORBIDDEN", "POST", COMMENTS, ["Thanks"], 400, 5],
  ["reply", "ineligibleAccount", "YOUTUBE_FORBIDDEN", "POST", COMMENTS, ["Thanks"], 403, 5],
  [
    "moderate",
    "forbidden",
    "YOUTUBE_FORBIDDEN",
    "POST",
    SET_MODERATION_STATUS,
    ["--publish"],
    403,
    5,
  ],
  [
    "moderate",
    "operationNotSupported",
    "YOUTUBE_FORBIDDEN",
    "POST",
    SET_MODERATION_STATUS,
    ["--publish"],
    400,
    5,
  ],
  [
    "delete",
    "commentNotFound",
    "YOUTUBE_NOT_FOUND",
    "DELETE",
    COMMENTS,
    ["--confirm", OWN.id],
    404,
    3,
  ],
] as const)(
  "comment %s that YouTube refuses with %s fails %s",
  async (verb, reason, code, method, url, flags, httpCode, exit) => {
    const target = verb === "delete" ? OWN : VIEWERS;
    const fake = await signedIn(cli, [ALICE], {
      routes: {
        [`GET ${COMMENTS}`]: [lookup(target)],
        [`${method} ${url}`]: [googleError({ httpCode, reason, message: "Refused." })],
      },
    });

    const { exitCode, error } = await cli.run(
      ["comment", verb, target.id, ...flags, "--account", ALICE.handle],
      fake.options(),
    );

    expect(exitCode).toBe(exit);
    expect(error?.code).toBe(code);
    expect(error?.details).toMatchObject({ httpCode, reason });
  },
);
