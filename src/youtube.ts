import { defineResource, type ErrorCodes } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { auth } from "./auth.ts";

const DATA_API = "https://www.googleapis.com/youtube/v3";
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

const GoogleReason = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })).min(1) }),
});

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
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const reason = GoogleReason.safeParse(body).data?.error.errors[0]?.reason;
        throw ctx.fail("YOUTUBE_REFUSED", `GET ${request.path} answered ${response.status}.`, {
          details: { httpCode: response.status, ...(reason === undefined ? {} : { reason }) },
        });
      }
      const parsed = schema.safeParse(body);
      if (!parsed.success) {
        throw ctx.fail("YOUTUBE_INVALID", `GET ${request.path} answered a body yt cannot read.`, {
          cause: parsed.error,
        });
      }
      return parsed.data;
    },
  }),
});
