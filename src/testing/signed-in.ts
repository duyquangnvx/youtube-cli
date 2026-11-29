import type { Cli } from "@duyquangnvx/agentcli";
import { signIn } from "@duyquangnvx/agentcli/testkit";
import { onTestFinished } from "vitest";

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
  type GoogleAnswers,
} from "./google.ts";

export const ALICE = { id: "UCalice000000000000000000", handle: "@alice" } as const;
export const BOB = { id: "UCbob00000000000000000000", handle: "@bob" } as const;

interface LaterAnswers {
  readonly channels?: readonly GoogleAnswer[];
  readonly tokens?: readonly GoogleAnswer[];
  readonly routes?: GoogleAnswers;
}

export interface SignedIn extends Google {
  readonly accessTokenOf: (channel: ChannelFixture) => string;
}

export const signedIn = async (
  cli: Cli,
  channels: readonly [ChannelFixture, ...ChannelFixture[]],
  later: LaterAnswers = {},
): Promise<SignedIn> => {
  const issued = channels.map((channel, index) => ({
    channel,
    accessToken: `ya29.a${index + 1}`,
    refreshToken: `1//r${index + 1}`,
  }));
  const google = await startGoogle({
    ...later.routes,
    [`POST ${TOKEN}`]: [...issued.map(tokenAnswer), ...(later.tokens ?? [])],
    [`GET ${CHANNELS}`]: [
      ...channels.map((channel) => channelList(channel)),
      ...(later.channels ?? []),
    ],
  });
  onTestFinished(google.dispose);
  for (const channel of channels) {
    const { exitCode, stderr } = await signIn(cli, { ...google.options(), redirect: approve });
    if (exitCode !== 0) throw new Error(`Signing ${channel.handle} in failed: ${stderr}`);
  }
  return {
    ...google,
    accessTokenOf: (channel) => {
      const token = issued.find((tokens) => tokens.channel.id === channel.id)?.accessToken;
      if (token === undefined) throw new Error(`${channel.handle} was not signed in.`);
      return token;
    },
  };
};
