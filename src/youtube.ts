import { defineResource, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import { DATA_API, jsonOf, refusalOf, type Refusal } from "./google.ts";
import { quotaResetAfter } from "./quota-reset.ts";

const UNAUTHORIZED = 401;

const youtubeErrors = {
  YOUTUBE_NOT_FOUND: {
    exit: "notFound",
    description:
      "YouTube has no such Channel, Video, Playlist, Comment or other object, or the Channel cannot see it; details.reason is Google's reason.",
  },
  YOUTUBE_FORBIDDEN: {
    exit: "permission",
    description:
      "YouTube does not let the Channel do this: the sign-in lacks the permission, or the Channel is closed or suspended; details.reason says which.",
  },
  YOUTUBE_INVALID_VALUE: {
    exit: "usage",
    description: "YouTube rejected a value the call passed; the message quotes Google's reason.",
  },
  QUOTA_EXCEEDED: {
    exit: "retryable",
    description:
      "The daily YouTube quota of yt's OAuth client is spent; details.retryAt is when it resets, at midnight Pacific Time.",
  },
  RATE_LIMITED: {
    exit: "retryable",
    description: "YouTube is turning calls away for sending too many too fast; re-run later.",
  },
  YOUTUBE_REFUSED: {
    exit: "failure",
    description:
      "YouTube refused the call for a reason yt does not map; details holds its HTTP code and Google's reason.",
  },
  YOUTUBE_INVALID: {
    exit: "failure",
    description: "YouTube answered with a body yt cannot read.",
  },
} satisfies ErrorCodes;

type RefusalCode = Exclude<keyof typeof youtubeErrors, "YOUTUBE_REFUSED" | "YOUTUBE_INVALID">;

const CODE_OF_REASON: ReadonlyMap<string, RefusalCode> = new Map([
  ["notFound", "YOUTUBE_NOT_FOUND"],
  ["channelNotFound", "YOUTUBE_NOT_FOUND"],
  ["videoNotFound", "YOUTUBE_NOT_FOUND"],
  ["playlistNotFound", "YOUTUBE_NOT_FOUND"],
  ["playlistItemNotFound", "YOUTUBE_NOT_FOUND"],
  ["commentNotFound", "YOUTUBE_NOT_FOUND"],
  ["commentThreadNotFound", "YOUTUBE_NOT_FOUND"],
  ["parentCommentNotFound", "YOUTUBE_NOT_FOUND"],
  ["captionNotFound", "YOUTUBE_NOT_FOUND"],
  ["categoryNotFound", "YOUTUBE_NOT_FOUND"],
  ["videoCategoryNotFound", "YOUTUBE_NOT_FOUND"],
  ["channelSectionNotFound", "YOUTUBE_NOT_FOUND"],
  ["subscriptionNotFound", "YOUTUBE_NOT_FOUND"],
  ["forbidden", "YOUTUBE_FORBIDDEN"],
  ["insufficientPermissions", "YOUTUBE_FORBIDDEN"],
  ["insufficientCapabilities", "YOUTUBE_FORBIDDEN"],
  ["channelForbidden", "YOUTUBE_FORBIDDEN"],
  ["playlistForbidden", "YOUTUBE_FORBIDDEN"],
  ["channelSectionForbidden", "YOUTUBE_FORBIDDEN"],
  ["subscriptionForbidden", "YOUTUBE_FORBIDDEN"],
  ["accountDelegationForbidden", "YOUTUBE_FORBIDDEN"],
  ["authenticatedUserNotChannel", "YOUTUBE_FORBIDDEN"],
  ["authenticatedUserAccountClosed", "YOUTUBE_FORBIDDEN"],
  ["authenticatedUserAccountSuspended", "YOUTUBE_FORBIDDEN"],
  ["channelClosed", "YOUTUBE_FORBIDDEN"],
  ["channelSuspended", "YOUTUBE_FORBIDDEN"],
  ["invalidValue", "YOUTUBE_INVALID_VALUE"],
  ["invalidPageToken", "YOUTUBE_INVALID_VALUE"],
  ["invalidLanguage", "YOUTUBE_INVALID_VALUE"],
  ["invalidRegionCode", "YOUTUBE_INVALID_VALUE"],
  ["unsupportedLanguageCode", "YOUTUBE_INVALID_VALUE"],
  ["unsupportedRegionCode", "YOUTUBE_INVALID_VALUE"],
  ["rateLimitExceeded", "RATE_LIMITED"],
  ["userRateLimitExceeded", "RATE_LIMITED"],
  ["quotaExceeded", "QUOTA_EXCEEDED"],
]);

interface YoutubeRequest {
  readonly path: `/${string}`;
  readonly query: Readonly<Record<string, string>>;
}

export interface Youtube {
  readonly get: <T>(request: YoutubeRequest, schema: z.ZodType<T>) => Promise<T>;
}

export const youtube = defineResource({
  uses: { auth },
  errors: youtubeErrors,
  create: (ctx): Youtube => {
    const refused = (refusal: Refusal, message: string) => {
      const code = refusal.reason === undefined ? undefined : CODE_OF_REASON.get(refusal.reason);
      switch (code) {
        case undefined:
          return ctx.fail("YOUTUBE_REFUSED", message, { details: refusal.details });
        case "QUOTA_EXCEEDED": {
          const retryAt = quotaResetAfter(ctx.clock.now()).toISOString();
          return ctx.fail(code, message, {
            details: { ...refusal.details, retryAt },
            hint: `Re-run the same call after ${retryAt}, when the daily quota resets.`,
          });
        }
        case "RATE_LIMITED":
          return ctx.fail(code, message, {
            details: refusal.details,
            hint: "Wait, then re-run the same call.",
          });
        case "YOUTUBE_NOT_FOUND":
        case "YOUTUBE_FORBIDDEN":
        case "YOUTUBE_INVALID_VALUE":
          return ctx.fail(code, message, { details: refusal.details });
      }
    };
    return {
      get: async (request, schema) => {
        const url = new URL(`${DATA_API}${request.path}`);
        for (const [name, value] of Object.entries(request.query))
          url.searchParams.set(name, value);
        const token = await ctx.auth.token();
        const response = await ctx.fetch(url, { headers: { authorization: `Bearer ${token}` } });
        if (response.status === UNAUTHORIZED) throw await ctx.auth.rejected(token);
        const json = await jsonOf(response);
        if (!response.ok) {
          const refusal = refusalOf(response.status, json.ok ? json.body : undefined);
          const said = [refusal.reason, refusal.message].filter(Boolean).join(": ");
          const message = `GET ${request.path} answered ${response.status}${said === "" ? "." : ` ${said}`}`;
          throw refused(refusal, message);
        }
        if (!json.ok) {
          throw ctx.fail(
            "YOUTUBE_INVALID",
            `GET ${request.path} answered 200 with a body that is not JSON.`,
            {
              cause: json.error,
            },
          );
        }
        const parsed = schema.safeParse(json.body);
        if (!parsed.success) {
          throw ctx.fail(
            "YOUTUBE_INVALID",
            `GET ${request.path} answered 200 with a body yt cannot read: ${z.prettifyError(parsed.error)}`,
            { cause: parsed.error },
          );
        }
        return parsed.data;
      },
    };
  },
});
