import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { RunOptions } from "@duyquangnvx/agentcli";

const START = Date.parse("2026-11-29T03:00:00Z");

interface GoogleRequest {
  readonly method: string;
  readonly url: URL;
  readonly authorization: string | null;
  readonly body: string | undefined;
}

export interface GoogleAnswer {
  readonly httpCode?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body: unknown;
}

const STATUS_OF_CODE: Readonly<Record<number, string>> = {
  400: "INVALID_ARGUMENT",
  401: "UNAUTHENTICATED",
  403: "PERMISSION_DENIED",
  404: "NOT_FOUND",
  429: "RESOURCE_EXHAUSTED",
  500: "INTERNAL",
  503: "UNAVAILABLE",
};

export const googleError = (
  httpCode: number,
  reason: string,
  message: string,
  domain = "youtube",
): GoogleAnswer => ({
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

const bodyText = (body: RequestInit["body"]): string | undefined => {
  if (body === undefined || body === null) return undefined;
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  return `<${body.constructor.name}>`;
};

type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface Google {
  readonly fetch: Fetch;
  readonly options: (env?: Record<string, string>) => RunOptions;
  readonly requests: readonly GoogleRequest[];
  readonly dispose: () => Promise<void>;
}

export const startGoogle = async (
  answers: Record<string, readonly GoogleAnswer[]> = {},
): Promise<Google> => {
  const configHome = await mkdtemp(join(tmpdir(), "yt-test-"));
  const requests: GoogleRequest[] = [];
  const served = new Map<string, number>();
  let now = START;

  const fetch: Fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = init?.method ?? "GET";
    requests.push({
      method,
      url,
      authorization: new Headers(init?.headers).get("authorization"),
      body: bodyText(init?.body),
    });
    const route = `${method} ${url.origin}${url.pathname}`;
    const index = served.get(route) ?? 0;
    const answer = answers[route]?.[index];
    if (answer === undefined)
      throw new Error(`The fake Google has no answer for ${route} #${index}.`);
    served.set(route, index + 1);
    return Response.json(answer.body, {
      status: answer.httpCode ?? 200,
      headers: answer.headers ?? {},
    });
  };

  return {
    fetch,
    options: (env = {}) => ({
      env: { XDG_CONFIG_HOME: configHome, AGENTCLI_TOKEN_STORE: "file", ...env },
      fetch,
      clock: {
        now: () => now,
        sleep: async (ms: number) => {
          now += ms;
        },
      },
    }),
    requests,
    dispose: () => rm(configHome, { recursive: true, force: true }),
  };
};
