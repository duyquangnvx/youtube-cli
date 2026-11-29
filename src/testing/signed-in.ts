import type { Cli } from "@duyquangnvx/agentcli";
import { signIn } from "@duyquangnvx/agentcli/testkit";

import {
  approve,
  CHANNELS,
  channelList,
  startGoogle,
  TOKEN,
  tokenAnswer,
  type ChannelFixture,
  type Google,
  type GoogleAnswer,
} from "./google.ts";

export const ALICE = { id: "UCalice000000000000000000", handle: "@alice" } as const;
export const BOB = { id: "UCbob00000000000000000000", handle: "@bob" } as const;

interface LaterAnswers {
  readonly channels?: readonly GoogleAnswer[];
  readonly tokens?: readonly GoogleAnswer[];
}

export const signedIn = async (
  cli: Cli,
  channels: readonly [ChannelFixture, ...ChannelFixture[]],
  later: LaterAnswers = {},
): Promise<Google> => {
  const google = await startGoogle({
    [`POST ${TOKEN}`]: [
      ...channels.map((_, index) =>
        tokenAnswer({ accessToken: `ya29.a${index + 1}`, refreshToken: `1//r${index + 1}` }),
      ),
      ...(later.tokens ?? []),
    ],
    [`GET ${CHANNELS}`]: [
      ...channels.map((channel) => channelList(channel)),
      ...(later.channels ?? []),
    ],
  });
  for (const channel of channels) {
    const { exitCode, stderr } = await signIn(cli, { ...google.options(), redirect: approve });
    if (exitCode !== 0) throw new Error(`Signing ${channel.handle} in failed: ${stderr}`);
  }
  return google;
};
