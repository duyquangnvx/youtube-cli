import { defineResource, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";
import { DATA_API, jsonOf, refusalDetails } from "./google.ts";
const UNAUTHORIZED = 401;

const youtubeErrors = {
  YOUTUBE_REFUSED: {
    exit: "failure",
    description: "YouTube refused the call; details holds its HTTP code and Google's reason.",
  },
  YOUTUBE_INVALID: {
    exit: "failure",
    description: "YouTube answered with a body yt cannot read.",
  },
} satisfies ErrorCodes;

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
  create: (ctx): Youtube => ({
    get: async (request, schema) => {
      const url = new URL(`${DATA_API}${request.path}`);
      for (const [name, value] of Object.entries(request.query)) url.searchParams.set(name, value);
      const token = await ctx.auth.token();
      const response = await ctx.fetch(url, { headers: { authorization: `Bearer ${token}` } });
      if (response.status === UNAUTHORIZED) throw await ctx.auth.rejected(token);
      const json = await jsonOf(response);
      if (!response.ok) {
        throw ctx.fail("YOUTUBE_REFUSED", `GET ${request.path} answered ${response.status}.`, {
          details: refusalDetails(response.status, json.ok ? json.body : undefined),
        });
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
  }),
});
