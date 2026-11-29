import { oauth, rfc8252 } from "@duyquangnvx/agentcli/auth";
import { z } from "zod";

import { CHANNEL_PICKER_HINT, DATA_API, jsonOf, refusalDetails } from "./google.ts";

const SCOPES = [
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/yt-analytics-monetary.readonly",
];

const MY_CHANNEL = `${DATA_API}/channels?part=snippet&mine=true`;
const IDENTIFY_CALL = "GET /channels?part=snippet&mine=true";

const clientEnv = z.object({
  YT_CLIENT_ID: z.string().describe("The client id of the Operator's Google OAuth Desktop client"),
  YT_CLIENT_SECRET: z.string().describe("The client secret of that OAuth client"),
});

const MyChannels = z.object({
  items: z
    .array(z.object({ id: z.string().min(1), snippet: z.object({ customUrl: z.string().min(1) }) }))
    .default([]),
});

export const { login, logout, status, auth } = oauth({
  env: clientEnv,
  grant: ({ YT_CLIENT_ID, YT_CLIENT_SECRET }) =>
    rfc8252({
      clientId: YT_CLIENT_ID,
      clientSecret: YT_CLIENT_SECRET,
      scope: SCOPES.join(" "),
      metadata: {
        authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenEndpoint: "https://oauth2.googleapis.com/token",
        revocationEndpoint: "https://oauth2.googleapis.com/revoke",
      },
      authorizationParameters: { access_type: "offline", prompt: "consent" },
    }),
  tokenEnv: "YT_TOKEN",
  identify: async (token, ctx) => {
    const response = await ctx.fetch(MY_CHANNEL, { headers: { authorization: `Bearer ${token}` } });
    const json = await jsonOf(response);
    if (!response.ok) {
      throw ctx.invalid({
        details: refusalDetails(response.status, json.ok ? json.body : undefined),
      });
    }
    const channels = MyChannels.safeParse(json.ok ? json.body : undefined);
    if (!channels.success) {
      throw Object.assign(
        ctx.invalid({
          details: {
            call: IDENTIFY_CALL,
            expected: "JSON with items[].id and items[].snippet.customUrl",
          },
        }),
        { cause: json.ok ? channels.error : json.error },
      );
    }
    const [channel] = channels.data.items;
    if (channel === undefined) {
      throw ctx.invalid({
        hint: `The Google identity picked has no YouTube Channel. ${CHANNEL_PICKER_HINT}`,
      });
    }
    return { key: channel.id, label: channel.snippet.customUrl };
  },
});
