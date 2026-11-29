import { defineResource, type CliError, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import {
  cursorCodec,
  INVALID_CURSOR_HINT,
  INVALID_CURSOR_MESSAGE,
  invalidCursorError,
} from "./cursor.ts";
import { ANALYTICS_API, DATA_API, jsonOf, refusalOf, UPLOAD_API, type Refusal } from "./google.ts";
import { quotaResetAfter } from "./quota-reset.ts";

const UNAUTHORIZED = 401;
export const RESUME_INCOMPLETE = 308;
const UPLOAD_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const youtubeErrors = {
  YOUTUBE_NOT_FOUND: {
    exit: "notFound",
    description:
      "YouTube has no such Channel, Video, Playlist, Comment or other object, or the Channel cannot see it; details.reason is Google's reason.",
  },
  YOUTUBE_FORBIDDEN: {
    exit: "permission",
    description:
      "YouTube does not let the Channel do this, as when its comments are off or the Channel is closed or suspended; details.reason says which.",
  },
  YOUTUBE_SCOPE_MISSING: {
    exit: "permission",
    description:
      "The Channel's sign-in lacks a permission this call needs, unticked at Google's consent; the hint is the login that grants it.",
  },
  YOUTUBE_INVALID_VALUE: {
    exit: "usage",
    description: "YouTube rejected a value the call passed; the message quotes Google's reason.",
  },
  YOUTUBE_SCHEDULE_INVALID: {
    exit: "usage",
    description:
      "YouTube cannot apply the Video's publish time; the hint says what a schedule needs.",
  },
  QUOTA_EXCEEDED: {
    exit: "retryable",
    description:
      "The daily YouTube quota of yt's OAuth client is spent; details.retryAt is when it resets, at midnight Pacific Time.",
  },
  UPLOAD_LIMIT_REACHED: {
    exit: "retryable",
    description:
      "The Channel has uploaded as many Videos as YouTube lets it in 24 hours; details.retryAt is 24 hours from now, when Google says to try again.",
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
  ...invalidCursorError,
  YOUTUBE_INVALID: {
    exit: "failure",
    description: "YouTube answered with a body yt cannot read.",
  },
} satisfies ErrorCodes;

type RefusalCode = Exclude<keyof typeof youtubeErrors, "YOUTUBE_INVALID" | "INVALID_CURSOR">;

const HINT_OF_CODE: Partial<Record<RefusalCode, string>> = {
  YOUTUBE_SCOPE_MISSING:
    "Run yt auth login, pick this Channel and allow every permission Google asks for, then re-run the same call.",
  YOUTUBE_SCHEDULE_INVALID:
    "Give a publish time in the future, for a private Video that has never been published.",
  RATE_LIMITED: "Wait, then re-run the same call.",
};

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
  ["subscriberNotFound", "YOUTUBE_NOT_FOUND"],
  ["homeChannelNotFound", "YOUTUBE_NOT_FOUND"],
  ["forbidden", "YOUTUBE_FORBIDDEN"],
  ["insufficientCapabilities", "YOUTUBE_FORBIDDEN"],
  ["channelForbidden", "YOUTUBE_FORBIDDEN"],
  ["playlistForbidden", "YOUTUBE_FORBIDDEN"],
  ["playlistItemsNotAccessible", "YOUTUBE_FORBIDDEN"],
  ["playlistContainsMaximumNumberOfVideos", "YOUTUBE_FORBIDDEN"],
  ["channelSectionForbidden", "YOUTUBE_FORBIDDEN"],
  ["subscriptionForbidden", "YOUTUBE_FORBIDDEN"],
  ["commentsDisabled", "YOUTUBE_FORBIDDEN"],
  ["accountDelegationForbidden", "YOUTUBE_FORBIDDEN"],
  ["authenticatedUserNotChannel", "YOUTUBE_FORBIDDEN"],
  ["authenticatedUserAccountClosed", "YOUTUBE_FORBIDDEN"],
  ["authenticatedUserAccountSuspended", "YOUTUBE_FORBIDDEN"],
  ["channelClosed", "YOUTUBE_FORBIDDEN"],
  ["channelSuspended", "YOUTUBE_FORBIDDEN"],
  ["insufficientPermissions", "YOUTUBE_SCOPE_MISSING"],
  ["invalidValue", "YOUTUBE_INVALID_VALUE"],
  ["invalidPageToken", "YOUTUBE_INVALID_VALUE"],
  ["invalidLanguage", "YOUTUBE_INVALID_VALUE"],
  ["invalidRegionCode", "YOUTUBE_INVALID_VALUE"],
  ["unsupportedLanguageCode", "YOUTUBE_INVALID_VALUE"],
  ["unsupportedRegionCode", "YOUTUBE_INVALID_VALUE"],
  ["invalidTitle", "YOUTUBE_INVALID_VALUE"],
  ["invalidDescription", "YOUTUBE_INVALID_VALUE"],
  ["invalidTags", "YOUTUBE_INVALID_VALUE"],
  ["invalidCategoryId", "YOUTUBE_INVALID_VALUE"],
  ["invalidVideoMetadata", "YOUTUBE_INVALID_VALUE"],
  ["invalidChannelId", "YOUTUBE_INVALID_VALUE"],
  ["invalidPlaylistItemPosition", "YOUTUBE_INVALID_VALUE"],
  ["playlistOperationUnsupported", "YOUTUBE_INVALID_VALUE"],
  ["videoAlreadyInAnotherSeriesPlaylist", "YOUTUBE_INVALID_VALUE"],
  ["invalidResourceType", "YOUTUBE_INVALID_VALUE"],
  ["inValidPosition", "YOUTUBE_INVALID_VALUE"],
  ["manualSortRequired", "YOUTUBE_INVALID_VALUE"],
  ["invalidRating", "YOUTUBE_INVALID_VALUE"],
  ["forbiddenPrivacySetting", "YOUTUBE_INVALID_VALUE"],
  ["invalidImage", "YOUTUBE_INVALID_VALUE"],
  ["commentTextRequired", "YOUTUBE_INVALID_VALUE"],
  ["commentTextTooLong", "YOUTUBE_INVALID_VALUE"],
  ["invalidCustomEmoji", "YOUTUBE_INVALID_VALUE"],
  ["invalidCommentMetadata", "YOUTUBE_INVALID_VALUE"],
  ["parentIdMissing", "YOUTUBE_INVALID_VALUE"],
  ["banWithoutReject", "YOUTUBE_INVALID_VALUE"],
  ["operationNotSupported", "YOUTUBE_FORBIDDEN"],
  ["parentCommentIsPrivate", "YOUTUBE_FORBIDDEN"],
  ["ineligibleAccount", "YOUTUBE_FORBIDDEN"],
  ["invalidPublishAt", "YOUTUBE_SCHEDULE_INVALID"],
  ["rateLimitExceeded", "RATE_LIMITED"],
  ["userRateLimitExceeded", "RATE_LIMITED"],
  ["quotaExceeded", "QUOTA_EXCEEDED"],
  ["uploadLimitExceeded", "UPLOAD_LIMIT_REACHED"],
]);

interface YoutubeRequest {
  readonly path: `/${string}`;
  readonly query: Readonly<Record<string, string>>;
}

export interface PageRequest {
  readonly limit: number;
  readonly cursor: string | undefined;
}

export interface YoutubePage<T> {
  readonly items: T[];
  readonly cursor: string | undefined;
}

interface PageWalk {
  readonly pageSize: number;
  readonly scope: string;
}

export interface WalkedPage<T> {
  readonly items: T[];
  readonly resumeAfter: (consumed: number) => string | undefined;
}

const Position = z.object({
  scope: z.string(),
  pageToken: z.string().nullable(),
  skip: z.number().int().nonnegative(),
});
type Position = z.infer<typeof Position>;

const positions = cursorCodec(Position);

type Json = z.infer<ReturnType<typeof z.json>>;
export type JsonObject = { readonly [field: string]: Json };

type Method = "GET" | "POST" | "PUT" | "DELETE";

type UploadTarget =
  | { readonly kind: "uploadHost"; readonly request: YoutubeRequest }
  | { readonly kind: "session"; readonly url: string };

type Endpoint =
  | { readonly kind: "api"; readonly api: string; readonly request: YoutubeRequest }
  | UploadTarget;

interface UploadRequest {
  readonly method: "POST" | "PUT";
  readonly to: UploadTarget;
  readonly headers: Readonly<Record<string, string>>;
  readonly content: Blob | string;
  readonly idempotent?: boolean;
}

type Body =
  | { readonly kind: "none" }
  | { readonly kind: "json"; readonly json: JsonObject }
  | { readonly kind: "bytes"; readonly upload: UploadRequest };

export interface UploadAnswer {
  readonly httpCode: number;
  readonly headers: Headers;
  readonly read: <T>(schema: z.ZodType<T>) => Promise<T>;
}

const urlOf = (base: string, { path, query }: YoutubeRequest): URL => {
  const url = new URL(`${base}${path}`);
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  return url;
};

const targetOf = (method: Method, endpoint: Endpoint): { url: URL; call: string } => {
  switch (endpoint.kind) {
    case "api":
      return {
        url: urlOf(endpoint.api, endpoint.request),
        call: `${method} ${endpoint.request.path}`,
      };
    case "uploadHost":
      return {
        url: urlOf(UPLOAD_API, endpoint.request),
        call: `${method} /upload${endpoint.request.path}`,
      };
    case "session":
      return { url: new URL(endpoint.url), call: `${method} the upload session` };
  }
};

const sentOf = (body: Body) => {
  switch (body.kind) {
    case "none":
      return { headers: {} };
    case "json":
      return { headers: { "content-type": "application/json" }, body: JSON.stringify(body.json) };
    case "bytes": {
      const { headers, content, idempotent } = body.upload;
      return { headers, body: content, ...(idempotent === undefined ? {} : { idempotent }) };
    }
  }
};

const NONE: Body = { kind: "none" };
const jsonBody = (json: JsonObject | undefined): Body =>
  json === undefined ? NONE : { kind: "json", json };

type PageWalker = <T>(
  request: YoutubeRequest,
  item: z.ZodType<T>,
  cursor: string | undefined,
  walk: PageWalk,
) => AsyncGenerator<WalkedPage<T>, void, undefined>;

/**
 * `pages` yields a YouTube list one GET of `walk.pageSize` items at a time from `cursor`, and each page's
 * `resumeAfter(n)` is the cursor after its first `n` items, undefined once none remain. A cursor holds Google's page
 * token, the items of that page already handed out and `walk.scope`, so it is valid only for the same scope; any other
 * fails INVALID_CURSOR.
 */
export interface Youtube {
  readonly get: <T>(request: YoutubeRequest, schema: z.ZodType<T>) => Promise<T>;
  readonly list: <T>(
    request: YoutubeRequest,
    item: z.ZodType<T>,
    page: PageRequest,
    walk: PageWalk,
  ) => Promise<YoutubePage<T>>;
  readonly pages: PageWalker;
  readonly post: <T>(request: YoutubeRequest, body: JsonObject, schema: z.ZodType<T>) => Promise<T>;
  readonly put: <T>(request: YoutubeRequest, body: JsonObject, schema: z.ZodType<T>) => Promise<T>;
  readonly postNoContent: (request: YoutubeRequest) => Promise<void>;
  readonly delete: (request: YoutubeRequest) => Promise<void>;
  readonly report: <T>(query: Readonly<Record<string, string>>, schema: z.ZodType<T>) => Promise<T>;
  readonly upload: (request: UploadRequest) => Promise<UploadAnswer>;
}

interface Exchange {
  readonly call: string;
  readonly response: Response;
}

export const youtube = defineResource({
  uses: { auth },
  errors: youtubeErrors,
  create: (ctx): Youtube => {
    const refused = (call: string, refusal: Refusal): CliError => {
      const { reason } = refusal.details;
      const code =
        (reason === undefined ? undefined : CODE_OF_REASON.get(reason)) ?? "YOUTUBE_REFUSED";
      const message = `${call} answered ${refusal.answer}`;
      if (code === "QUOTA_EXCEEDED") {
        const retryAt = quotaResetAfter(ctx.clock.now()).toISOString();
        return ctx.fail(code, message, {
          details: { ...refusal.details, retryAt },
          hint: `Re-run the same call after ${retryAt}, when the daily quota resets.`,
        });
      }
      if (code === "UPLOAD_LIMIT_REACHED") {
        const retryAt = new Date(ctx.clock.now() + UPLOAD_LIMIT_WINDOW_MS).toISOString();
        return ctx.fail(code, message, {
          details: { ...refusal.details, retryAt },
          hint: `Nothing was uploaded. Tell the user, and re-run the same call after ${retryAt}.`,
        });
      }
      const hint = HINT_OF_CODE[code];
      return ctx.fail(code, message, {
        details: refusal.details,
        ...(hint === undefined ? {} : { hint }),
      });
    };
    const exchange = async (endpoint: Endpoint, method: Method, body: Body): Promise<Exchange> => {
      const { url, call } = targetOf(method, endpoint);
      const { headers, ...sent } = sentOf(body);
      const token = await ctx.auth.token();
      const response = await ctx.fetch(url, {
        method,
        headers: { ...headers, authorization: `Bearer ${token}` },
        ...sent,
      });
      if (response.status === UNAUTHORIZED) throw await ctx.auth.rejected(token);
      const resumable = endpoint.kind !== "api" && response.status === RESUME_INCOMPLETE;
      if (!response.ok && !resumable) {
        const json = await jsonOf(response);
        throw refused(call, refusalOf(response.status, json.ok ? json.body : undefined));
      }
      return { call, response };
    };

    const read = async <T>({ call, response }: Exchange, schema: z.ZodType<T>): Promise<T> => {
      const json = await jsonOf(response);
      if (!json.ok) {
        throw ctx.fail(
          "YOUTUBE_INVALID",
          `${call} answered ${response.status} with a body that is not JSON.`,
          { cause: json.error },
        );
      }
      const result = schema.safeParse(json.body);
      if (!result.success) {
        throw ctx.fail(
          "YOUTUBE_INVALID",
          `${call} answered ${response.status} with a body yt cannot read: ${z.prettifyError(result.error)}`,
          { cause: result.error },
        );
      }
      return result.data;
    };

    const parsed = async <T>(
      api: string,
      method: Method,
      request: YoutubeRequest,
      body: JsonObject | undefined,
      schema: z.ZodType<T>,
    ): Promise<T> =>
      read(await exchange({ kind: "api", api, request }, method, jsonBody(body)), schema);

    const bare = async (method: "POST" | "DELETE", request: YoutubeRequest): Promise<void> => {
      await exchange({ kind: "api", api: DATA_API, request }, method, NONE);
    };

    const get = <T>(request: YoutubeRequest, schema: z.ZodType<T>): Promise<T> =>
      parsed(DATA_API, "GET", request, undefined, schema);

    async function* pages<T>(
      request: YoutubeRequest,
      item: z.ZodType<T>,
      cursor: string | undefined,
      walk: PageWalk,
    ): AsyncGenerator<WalkedPage<T>, void, undefined> {
      const { pageSize, scope } = walk;
      if (!Number.isInteger(pageSize) || pageSize < 1)
        throw new RangeError(
          `youtube.pages: a page size is an integer of at least 1, not ${pageSize}.`,
        );
      const start =
        cursor === undefined ? { scope, pageToken: null, skip: 0 } : positions.decode(cursor);
      if (start === undefined || start.scope !== scope)
        throw ctx.fail("INVALID_CURSOR", INVALID_CURSOR_MESSAGE, { hint: INVALID_CURSOR_HINT });
      const pageSchema = z.object({
        items: z.array(item).default([]),
        nextPageToken: z.string().optional(),
      });
      let position: Position | undefined = start;
      while (position !== undefined) {
        const { pageToken, skip }: Position = position;
        const page: z.infer<typeof pageSchema> = await get(
          {
            path: request.path,
            query: {
              ...request.query,
              maxResults: String(pageSize),
              ...(pageToken === null ? {} : { pageToken }),
            },
          },
          pageSchema,
        );
        const items = page.items.slice(skip);
        const next: Position | undefined =
          page.nextPageToken === undefined
            ? undefined
            : { scope, pageToken: page.nextPageToken, skip: 0 };
        yield {
          items,
          resumeAfter: (consumed) => {
            if (consumed < items.length)
              return positions.encode({ scope, pageToken, skip: skip + consumed });
            return next === undefined ? undefined : positions.encode(next);
          },
        };
        position = next;
      }
    }

    const list = async <T>(
      request: YoutubeRequest,
      item: z.ZodType<T>,
      { limit, cursor }: PageRequest,
      walk: PageWalk,
    ): Promise<YoutubePage<T>> => {
      const items: T[] = [];
      for await (const page of pages(request, item, cursor, walk)) {
        const taken = page.items.slice(0, limit - items.length);
        items.push(...taken);
        if (items.length >= limit) return { items, cursor: page.resumeAfter(taken.length) };
      }
      return { items, cursor: undefined };
    };

    return {
      get,
      list,
      pages,
      post: (request, body, schema) => parsed(DATA_API, "POST", request, body, schema),
      put: (request, body, schema) => parsed(DATA_API, "PUT", request, body, schema),
      postNoContent: (request) => bare("POST", request),
      delete: (request) => bare("DELETE", request),
      report: (query, schema) =>
        parsed(ANALYTICS_API, "GET", { path: "/reports", query }, undefined, schema),
      upload: async (upload) => {
        const answer = await exchange(upload.to, upload.method, { kind: "bytes", upload });
        return {
          httpCode: answer.response.status,
          headers: answer.response.headers,
          read: (schema) => read(answer, schema),
        };
      },
    };
  },
});
