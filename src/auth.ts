import { oauth, rfc8252 } from "@duyquangnvx/agentcli/auth";
import { z } from "zod";

const SCOPES = [
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/yt-analytics-monetary.readonly",
];

const MY_CHANNEL = "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";

const clientEnv = z.object({
  YT_CLIENT_ID: z.string().describe("The client id of the Operator's Google OAuth Desktop client"),
  YT_CLIENT_SECRET: z.string().describe("The client secret of that OAuth client"),
});

const MyChannels = z.object({
  items: z
    .array(z.object({ id: z.string().min(1), snippet: z.object({ customUrl: z.string().min(1) }) }))
    .default([]),
});

const GoogleReason = z.object({
  error: z.object({ errors: z.array(z.object({ reason: z.string() })).min(1) }),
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
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const reason = GoogleReason.safeParse(body).data?.error.errors[0]?.reason;
      throw ctx.invalid({
        details: { httpCode: response.status, ...(reason === undefined ? {} : { reason }) },
      });
    }
    const channels = MyChannels.safeParse(body);
    if (!channels.success) throw ctx.invalid();
    const [channel] = channels.data.items;
    if (channel === undefined) {
      throw ctx.invalid({
        hint: "The Google identity picked has no YouTube Channel. Run yt auth login again and pick the Channel at Google's channel picker.",
      });
    }
    return { key: channel.id, label: channel.snippet.customUrl };
  },
});
