import { expect, test } from "vitest";

import { cli } from "./cli.ts";
import {
  googleError,
  HOUR_MS,
  tokenAnswer,
  type Google,
  type GoogleAnswer,
} from "./testing/google.ts";
import { ALICE, signedIn } from "./testing/signed-in.ts";

const refusedWith = async (
  httpCode: number,
  reason: string,
  tokens: readonly GoogleAnswer[] = [],
): Promise<Google> =>
  signedIn(cli, [ALICE], {
    channels: [googleError({ httpCode, reason, message: `Google says ${reason}.` })],
    tokens,
  });

test.each([
  [404, "notFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "channelNotFound", "YOUTUBE_NOT_FOUND", 3],
  [403, "channelNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "videoNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "playlistNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "playlistItemNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "commentNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "commentThreadNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "parentCommentNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "captionNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "categoryNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "videoCategoryNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "channelSectionNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "subscriptionNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "subscriberNotFound", "YOUTUBE_NOT_FOUND", 3],
  [404, "homeChannelNotFound", "YOUTUBE_NOT_FOUND", 3],
  [403, "forbidden", "YOUTUBE_FORBIDDEN", 5],
  [403, "insufficientPermissions", "YOUTUBE_SCOPE_MISSING", 5],
  [403, "commentsDisabled", "YOUTUBE_FORBIDDEN", 5],
  [403, "insufficientCapabilities", "YOUTUBE_FORBIDDEN", 5],
  [403, "channelForbidden", "YOUTUBE_FORBIDDEN", 5],
  [403, "playlistForbidden", "YOUTUBE_FORBIDDEN", 5],
  [403, "channelSectionForbidden", "YOUTUBE_FORBIDDEN", 5],
  [403, "subscriptionForbidden", "YOUTUBE_FORBIDDEN", 5],
  [403, "accountDelegationForbidden", "YOUTUBE_FORBIDDEN", 5],
  [403, "authenticatedUserNotChannel", "YOUTUBE_FORBIDDEN", 5],
  [403, "authenticatedUserAccountClosed", "YOUTUBE_FORBIDDEN", 5],
  [403, "authenticatedUserAccountSuspended", "YOUTUBE_FORBIDDEN", 5],
  [403, "channelClosed", "YOUTUBE_FORBIDDEN", 5],
  [403, "channelSuspended", "YOUTUBE_FORBIDDEN", 5],
  [400, "invalidValue", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidPageToken", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidLanguage", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidRegionCode", "YOUTUBE_INVALID_VALUE", 2],
  [400, "unsupportedLanguageCode", "YOUTUBE_INVALID_VALUE", 2],
  [400, "unsupportedRegionCode", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidTitle", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidDescription", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidTags", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidCategoryId", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidVideoMetadata", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidChannelId", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidPlaylistItemPosition", "YOUTUBE_INVALID_VALUE", 2],
  [400, "inValidPosition", "YOUTUBE_INVALID_VALUE", 2],
  [400, "manualSortRequired", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidRating", "YOUTUBE_INVALID_VALUE", 2],
  [403, "forbiddenPrivacySetting", "YOUTUBE_INVALID_VALUE", 2],
  [400, "invalidPublishAt", "YOUTUBE_SCHEDULE_INVALID", 2],
  [403, "rateLimitExceeded", "RATE_LIMITED", 4],
  [400, "rateLimitExceeded", "RATE_LIMITED", 4],
  [403, "userRateLimitExceeded", "RATE_LIMITED", 4],
  [403, "quotaExceeded", "QUOTA_EXCEEDED", 4],
] as const)(
  "a %i %s from YouTube fails %s (exit %i) with Google's reason in details",
  async (httpCode, reason, code, exit) => {
    const fake = await refusedWith(httpCode, reason);

    const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

    expect(exitCode).toBe(exit);
    expect(error?.code).toBe(code);
    expect(error?.details).toMatchObject({ httpCode, reason });
    expect(error?.message).toContain(`Google says ${reason}.`);
  },
);

test("insufficientPermissions points at a login that allows every permission", async () => {
  const fake = await refusedWith(403, "insufficientPermissions");

  const { error } = await cli.run(["channel", "get"], fake.options());

  expect(error?.hint).toContain("yt auth login");
  expect(error?.hint).toContain("allow every permission");
});

test("invalidPublishAt says what a schedule needs to apply", async () => {
  const fake = await refusedWith(400, "invalidPublishAt");

  const { error } = await cli.run(["channel", "get"], fake.options());

  expect(error?.hint).toContain("in the future");
  expect(error?.hint).toContain("private");
});

test("quotaExceeded fails QUOTA_EXCEEDED with retryAt at the next midnight Pacific Time", async () => {
  const fake = await refusedWith(403, "quotaExceeded");

  const { error } = await cli.run(["channel", "get"], fake.options());

  expect(error?.details).toEqual({
    httpCode: 403,
    reason: "quotaExceeded",
    retryAt: "2026-11-29T08:00:00.000Z",
  });
  expect(error?.retryable).toBe(true);
  expect(error?.hint).toContain("2026-11-29T08:00:00.000Z");
});

test("retryAt follows the clock: after Pacific midnight it is the midnight after", async () => {
  const fake = await refusedWith(403, "quotaExceeded", [tokenAnswer({ accessToken: "ya29.a2" })]);
  fake.pass(6 * HOUR_MS);

  const { error } = await cli.run(["channel", "get"], fake.options());

  expect(error?.details).toMatchObject({ retryAt: "2026-11-30T08:00:00.000Z" });
});

test.each([
  [400, "badRequest"],
  [400, "invalidPart"],
  [403, "someReasonGoogleAddsLater"],
])(
  "a %i %s, a reason yt does not map, fails YOUTUBE_REFUSED (exit 1) with the reason",
  async (httpCode, reason) => {
    const fake = await refusedWith(httpCode, reason);

    const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

    expect(exitCode).toBe(1);
    expect(error).toMatchObject({ code: "YOUTUBE_REFUSED", details: { httpCode, reason } });
  },
);

test("a refusal without Google's error body fails YOUTUBE_REFUSED with only the HTTP code", async () => {
  const fake = await signedIn(cli, [ALICE], { channels: [{ httpCode: 404, body: "Not Found" }] });

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(1);
  expect(error).toMatchObject({ code: "YOUTUBE_REFUSED", details: { httpCode: 404 } });
  expect(error?.details).not.toHaveProperty("reason");
});
