import { signIn } from "@duyquangnvx/agentcli/testkit";
import { afterEach, expect, test } from "vitest";

import { cli } from "../cli.ts";
import {
  ACCESS_TOKEN_LIFETIME_S,
  approve,
  decline,
  CHANNELS,
  googleError,
  oauthError,
  CLIENT_ID,
  CLIENT_SECRET,
  channelList,
  REVOKE,
  startGoogle,
  TOKEN,
  tokenAnswer,
  type Google,
} from "../testing/google.ts";

const ALICE = { id: "UCalice000000000000000000", handle: "@alice" };
const BOB = { id: "UCbob00000000000000000000", handle: "@bob" };
const MS_PER_S = 1000;
const EXPIRES_AT = "2026-11-29T03:59:59.000Z";

let google: Google | undefined;

afterEach(async () => {
  await google?.dispose();
  google = undefined;
});

const formOf = (body: string | undefined): Record<string, string> =>
  Object.fromEntries(new URLSearchParams(body ?? ""));

test("login asks Google for every scope offline, exchanges the code and reports the Channel by handle and id", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" })],
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
  });
  google = fake;
  let asked: URL | undefined;

  const { exitCode, data } = await signIn(cli, {
    ...fake.options(),
    redirect: (authorizationUrl) => {
      asked = authorizationUrl;
      return approve(authorizationUrl);
    },
  });

  expect(exitCode).toBe(0);
  expect(data).toEqual({ state: "signed-in", account: { key: ALICE.id, label: ALICE.handle } });
  expect(asked?.origin + (asked?.pathname ?? "")).toBe(
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  expect(Object.fromEntries(asked?.searchParams ?? [])).toMatchObject({
    client_id: CLIENT_ID,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    code_challenge_method: "S256",
    scope: [
      "https://www.googleapis.com/auth/youtube",
      "https://www.googleapis.com/auth/youtube.force-ssl",
      "https://www.googleapis.com/auth/yt-analytics.readonly",
      "https://www.googleapis.com/auth/yt-analytics-monetary.readonly",
    ].join(" "),
  });
  const [exchange, identify] = fake.requests;
  expect(formOf(exchange?.body)).toMatchObject({
    grant_type: "authorization_code",
    code: "code-1",
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    redirect_uri: asked?.searchParams.get("redirect_uri"),
  });
  expect(identify?.authorization).toBe("Bearer ya29.a1");
  expect(Object.fromEntries(identify?.url.searchParams ?? [])).toEqual({
    part: "snippet",
    mine: "true",
  });
});

test("two Channels signed in both show in auth status, and signing one in again replaces it with its new handle", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [
      tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" }),
      tokenAnswer({ accessToken: "ya29.b1", refreshToken: "1//r2" }),
      tokenAnswer({ accessToken: "ya29.a2", refreshToken: "1//r3" }),
    ],
    [`GET ${CHANNELS}`]: [
      channelList(ALICE),
      channelList(BOB),
      channelList({ ...ALICE, handle: "@alice-renamed" }),
    ],
  });
  google = fake;
  await signIn(cli, { ...fake.options(), redirect: approve });
  await signIn(cli, { ...fake.options(), redirect: approve });

  const both = await cli.run(["auth", "status"], fake.options());
  const again = await signIn(cli, { ...fake.options(), redirect: approve });
  const after = await cli.run(["auth", "status"], fake.options());

  expect(both.exitCode).toBe(0);
  expect(both.data).toEqual({
    signedIn: true,
    server: "https://oauth2.googleapis.com",
    source: "store",
    accounts: [
      { key: ALICE.id, label: ALICE.handle, expiresAt: EXPIRES_AT },
      { key: BOB.id, label: BOB.handle, expiresAt: EXPIRES_AT },
    ],
  });
  expect(again.data).toEqual({
    state: "signed-in",
    account: { key: ALICE.id, label: "@alice-renamed" },
  });
  expect(after.data).toMatchObject({
    accounts: [
      { key: ALICE.id, label: "@alice-renamed" },
      { key: BOB.id, label: BOB.handle },
    ],
  });
});

test("logout --account by a handle in another case revokes that Channel's refresh token at Google and forgets only it", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [
      tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" }),
      tokenAnswer({ accessToken: "ya29.b1", refreshToken: "1//r2" }),
    ],
    [`GET ${CHANNELS}`]: [channelList(ALICE), channelList(BOB)],
    [`POST ${REVOKE}`]: [{ body: {} }],
  });
  google = fake;
  await signIn(cli, { ...fake.options(), redirect: approve });
  await signIn(cli, { ...fake.options(), redirect: approve });

  const { exitCode, data } = await cli.run(
    ["auth", "logout", "--account", "@ALICE"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({ revoked: true, cleared: true });
  const revoke = fake.requests.at(-1);
  expect(`${revoke?.method} ${revoke?.url.href}`).toBe(`POST ${REVOKE}`);
  expect(formOf(revoke?.body)).toEqual({
    token: "1//r1",
    token_type_hint: "refresh_token",
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
  });
  expect((await cli.run(["auth", "status"], fake.options())).data).toMatchObject({
    accounts: [{ key: BOB.id, label: BOB.handle }],
  });
});

test("logout without --account names the signed-in Channels and signs none out", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" })],
    [`GET ${CHANNELS}`]: [channelList(ALICE)],
  });
  google = fake;
  await signIn(cli, { ...fake.options(), redirect: approve });

  const { exitCode, error } = await cli.run(["auth", "logout"], fake.options());

  expect(exitCode).toBe(2);
  expect(error?.code).toBe("ACCOUNT_REQUIRED");
  expect(error?.message).toContain(ALICE.handle);
  expect((await cli.run(["auth", "status"], fake.options())).data).toMatchObject({
    accounts: [{ key: ALICE.id }],
  });
});

test("a 401 from YouTube refreshes the token at Google and fails TOKEN_REJECTED, and the re-run sends the fresh token", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [
      tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" }),
      tokenAnswer({ accessToken: "ya29.a2" }),
    ],
    [`GET ${CHANNELS}`]: [
      channelList(ALICE),
      googleError({ httpCode: 401, reason: "authError", message: "Invalid Credentials" }),
      channelList(ALICE),
    ],
  });
  google = fake;
  await signIn(cli, { ...fake.options(), redirect: approve });

  const rejected = await cli.run(["channel", "get"], fake.options());
  const rerun = await cli.run(["channel", "get"], fake.options());

  expect(rejected.exitCode).toBe(4);
  expect(rejected.error?.code).toBe("TOKEN_REJECTED");
  expect(rerun.exitCode).toBe(0);
  expect(rerun.data).toMatchObject({ id: ALICE.id, handle: ALICE.handle });
  const [, , rejectedCall, refresh, rerunCall] = fake.requests;
  expect(rejectedCall?.authorization).toBe("Bearer ya29.a1");
  expect(formOf(refresh?.body)).toEqual({
    grant_type: "refresh_token",
    refresh_token: "1//r1",
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
  });
  expect(rerunCall?.authorization).toBe("Bearer ya29.a2");
});

test("a refresh Google rejects with invalid_grant fails AUTH_REQUIRED naming the login command", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [
      tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" }),
      oauthError(400, "invalid_grant"),
    ],
    [`GET ${CHANNELS}`]: [
      channelList(ALICE),
      googleError({ httpCode: 401, reason: "authError", message: "Invalid Credentials" }),
    ],
  });
  google = fake;
  await signIn(cli, { ...fake.options(), redirect: approve });

  const { exitCode, error } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(5);
  expect(error?.code).toBe("AUTH_REQUIRED");
  expect(error?.hint).toContain("yt auth login");
});

test("an access token past its expiry is refreshed before the call, with no failure", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [
      tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" }),
      tokenAnswer({ accessToken: "ya29.a2" }),
    ],
    [`GET ${CHANNELS}`]: [channelList(ALICE), channelList(ALICE)],
  });
  google = fake;
  await signIn(cli, { ...fake.options(), redirect: approve });
  fake.pass(ACCESS_TOKEN_LIFETIME_S * MS_PER_S);

  const { exitCode } = await cli.run(["channel", "get"], fake.options());

  expect(exitCode).toBe(0);
  expect(
    fake.requests.map((request) => request.authorization ?? formOf(request.body).grant_type),
  ).toEqual(["authorization_code", "Bearer ya29.a1", "refresh_token", "Bearer ya29.a2"]);
});

test("a sign-in YouTube refuses to identify fails AUTH_PROVIDER_INVALID with Google's reason and stores nothing", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" })],
    [`GET ${CHANNELS}`]: [
      googleError({ httpCode: 403, reason: "youtubeSignupRequired", message: "Sign up first." }),
    ],
  });
  google = fake;

  const { exitCode, error } = await signIn(cli, { ...fake.options(), redirect: approve });

  expect(exitCode).toBe(1);
  expect(error).toMatchObject({
    code: "AUTH_PROVIDER_INVALID",
    details: { httpCode: 403, reason: "youtubeSignupRequired" },
  });
  expect((await cli.run(["auth", "status"], fake.options())).data).toMatchObject({
    accounts: [],
  });
});

test("a redirect with another state is refused, exchanges nothing and signs no Channel in", async () => {
  const fake = await startGoogle();
  google = fake;

  const { exitCode, error } = await signIn(cli, {
    ...fake.options(),
    redirect: () => new URLSearchParams({ code: "code-1", state: "forged" }),
  });

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("LOGIN_LISTENER_FAILED");
  expect(fake.requests).toEqual([]);
  expect((await cli.run(["auth", "status"], fake.options())).data).toMatchObject({
    signedIn: false,
    accounts: [],
  });
});

test("the user declining at Google fails LOGIN_DENIED and exchanges nothing", async () => {
  const fake = await startGoogle();
  google = fake;

  const { exitCode, error } = await signIn(cli, {
    ...fake.options(),
    redirect: decline("access_denied"),
  });

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("LOGIN_DENIED");
  expect(fake.requests).toEqual([]);
});

test("another error Google redirects with fails AUTH_PROVIDER_INVALID", async () => {
  const fake = await startGoogle();
  google = fake;

  const { exitCode, error } = await signIn(cli, {
    ...fake.options(),
    redirect: decline("admin_policy_enforced"),
  });

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("AUTH_PROVIDER_INVALID");
  expect(fake.requests).toEqual([]);
});

test("a sign-in whose Google identity has no Channel fails naming the channel picker and stores nothing", async () => {
  const fake = await startGoogle({
    [`POST ${TOKEN}`]: [tokenAnswer({ accessToken: "ya29.a1", refreshToken: "1//r1" })],
    [`GET ${CHANNELS}`]: [channelList()],
  });
  google = fake;

  const { exitCode, error } = await signIn(cli, { ...fake.options(), redirect: approve });

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("AUTH_PROVIDER_INVALID");
  expect(error?.hint).toContain("channel picker");
  expect((await cli.run(["auth", "status"], fake.options())).data).toMatchObject({
    accounts: [],
  });
});
