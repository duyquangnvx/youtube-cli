import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RunOptions } from "@duyquangnvx/agentcli";

const START = Date.parse("2026-11-29T03:00:00Z");

export const TOKEN = "https://oauth2.googleapis.com/token";
export const REVOKE = "https://oauth2.googleapis.com/revoke";
export const CHANNELS = "https://www.googleapis.com/youtube/v3/channels";
export const CLIENT_ID = "1234-fake.apps.googleusercontent.com";
export const CLIENT_SECRET = "GOCSPX-fake";
export const ACCESS_TOKEN_LIFETIME_S = 3599;
export const HOUR_MS = 3_600_000;

export interface GoogleRequest {
  readonly method: string;
  readonly url: URL;
  readonly headers: Headers;
  readonly authorization: string | null;
  readonly contentType: string | null;
  readonly body: string | undefined;
  readonly bytes: Uint8Array;
}

export interface GoogleAnswer {
  readonly httpCode?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
}

export type Responder = (request: GoogleRequest) => GoogleAnswer;

const STATUS_OF_CODE: Readonly<Record<number, string>> = {
  400: "INVALID_ARGUMENT",
  401: "UNAUTHENTICATED",
  403: "PERMISSION_DENIED",
  404: "NOT_FOUND",
  429: "RESOURCE_EXHAUSTED",
  500: "INTERNAL",
  503: "UNAVAILABLE",
};

interface GoogleErrorSpec {
  readonly httpCode: number;
  readonly reason: string;
  readonly message: string;
  readonly domain?: string;
}

export const googleError = ({
  httpCode,
  reason,
  message,
  domain = "youtube",
}: GoogleErrorSpec): GoogleAnswer => ({
  httpCode,
  body: {
    error: {
      code: httpCode,
      message,
      errors: [{ message, domain, reason }],
      status: STATUS_OF_CODE[httpCode] ?? "UNKNOWN",
    },
  },
});

interface IssuedTokens {
  readonly accessToken: string;
  readonly refreshToken?: string;
}

export const tokenAnswer = ({ accessToken, refreshToken }: IssuedTokens): GoogleAnswer => ({
  body: {
    access_token: accessToken,
    expires_in: ACCESS_TOKEN_LIFETIME_S,
    token_type: "Bearer",
    scope: "https://www.googleapis.com/auth/youtube",
    ...(refreshToken === undefined ? {} : { refresh_token: refreshToken }),
  },
});

export const oauthError = (httpCode: number, error: string): GoogleAnswer => ({
  httpCode,
  body: { error, error_description: `Google says ${error}.` },
});

export interface ChannelFixture {
  readonly id: string;
  readonly handle: string;
  readonly title?: string;
  readonly subscriberCount?: number;
  readonly videoCount?: number;
  readonly viewCount?: number;
}

export const channelList = (...channels: readonly ChannelFixture[]): GoogleAnswer => ({
  body: {
    kind: "youtube#channelListResponse",
    pageInfo: { totalResults: channels.length, resultsPerPage: 5 },
    items: channels.map(
      ({
        id,
        handle,
        title = `Channel ${handle}`,
        subscriberCount,
        videoCount = 0,
        viewCount = 0,
      }) => ({
        kind: "youtube#channel",
        id,
        snippet: { title, customUrl: handle },
        statistics: {
          viewCount: String(viewCount),
          videoCount: String(videoCount),
          hiddenSubscriberCount: subscriberCount === undefined,
          ...(subscriberCount === undefined ? {} : { subscriberCount: String(subscriberCount) }),
        },
      }),
    ),
  },
});

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

type GoogleOptions = Required<Pick<RunOptions, "env" | "fetch" | "clock">>;

export const approve = (authorizationUrl: URL): URLSearchParams =>
  new URLSearchParams({ code: "code-1", state: authorizationUrl.searchParams.get("state") ?? "" });

export const decline =
  (error: string) =>
  (authorizationUrl: URL): URLSearchParams =>
    new URLSearchParams({ error, state: authorizationUrl.searchParams.get("state") ?? "" });

export interface Google {
  readonly fetch: Fetch;
  readonly options: (env?: Readonly<Record<string, string>>) => GoogleOptions;
  readonly requests: readonly GoogleRequest[];
  readonly sleeps: readonly number[];
  readonly pass: (ms: number) => void;
  readonly dispose: () => Promise<void>;
}

export type GoogleAnswers = Readonly<Record<string, readonly GoogleAnswer[] | Responder>>;

const answerOf = (answers: GoogleAnswers, route: string, index: number, request: GoogleRequest) => {
  const answer = answers[route];
  return typeof answer === "function" ? answer(request) : answer?.[index];
};

export const startGoogle = async (answers: GoogleAnswers = {}): Promise<Google> => {
  const configHome = await mkdtemp(join(tmpdir(), "yt-test-"));
  const requests: GoogleRequest[] = [];
  const sleeps: number[] = [];
  const served = new Map<string, number>();
  let now = START;

  const fetch: Fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const bytes = new Uint8Array(await request.arrayBuffer());
    const recorded: GoogleRequest = {
      method: request.method,
      url,
      headers: request.headers,
      authorization: request.headers.get("authorization"),
      contentType: request.headers.get("content-type"),
      body: bytes.length === 0 ? undefined : new TextDecoder().decode(bytes),
      bytes,
    };
    requests.push(recorded);
    const route = `${request.method} ${url.origin}${url.pathname}`;
    const index = served.get(route) ?? 0;
    served.set(route, index + 1);
    const answer = answerOf(answers, route, index, recorded);
    if (answer === undefined)
      throw new Error(`The fake Google has no answer for ${route} #${index}.`);
    const responseInit = { status: answer.httpCode ?? 200, headers: answer.headers ?? {} };
    return answer.body === undefined
      ? new Response(null, responseInit)
      : Response.json(answer.body, responseInit);
  };

  return {
    fetch,
    options: (env = {}) => ({
      env: {
        XDG_CONFIG_HOME: configHome,
        AGENTCLI_TOKEN_STORE: "file",
        YT_CLIENT_ID: CLIENT_ID,
        YT_CLIENT_SECRET: CLIENT_SECRET,
        ...env,
      },
      fetch,
      clock: {
        now: () => now,
        sleep: async (ms: number) => {
          sleeps.push(ms);
          now += ms;
        },
      },
    }),
    requests,
    sleeps,
    pass: (ms) => {
      now += ms;
    },
    dispose: () => rm(configHome, { recursive: true, force: true }),
  };
};
