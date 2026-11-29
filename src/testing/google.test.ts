import { afterEach, expect, test } from "vitest";

import { googleError, startGoogle, type Google } from "./google.ts";

const CHANNELS = "https://www.googleapis.com/youtube/v3/channels";

let google: Google | undefined;

afterEach(async () => {
  await google?.dispose();
  google = undefined;
});

test("an answered route replies with Google's error shape and records the request", async () => {
  const fake = await startGoogle({
    [`GET ${CHANNELS}`]: [
      googleError({
        httpCode: 403,
        reason: "quotaExceeded",
        message: "Quota exceeded.",
        domain: "youtube.quota",
      }),
    ],
  });
  google = fake;

  const response = await fake.fetch(`${CHANNELS}?part=snippet&mine=true`, {
    headers: { authorization: "Bearer at-1" },
  });

  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: {
      code: 403,
      message: "Quota exceeded.",
      errors: [{ message: "Quota exceeded.", domain: "youtube.quota", reason: "quotaExceeded" }],
      status: "PERMISSION_DENIED",
    },
  });
  expect(fake.requests).toMatchObject([{ method: "GET", authorization: "Bearer at-1" }]);
});

test("a Request passed as input is recorded with its own method, authorization and body", async () => {
  const fake = await startGoogle({ [`POST ${CHANNELS}`]: [{ body: {} }] });
  google = fake;

  await fake.fetch(
    new Request(CHANNELS, {
      method: "POST",
      headers: { authorization: "Bearer at-2" },
      body: '{"id":"UC1"}',
    }),
  );

  expect(fake.requests).toMatchObject([
    { method: "POST", authorization: "Bearer at-2", body: '{"id":"UC1"}' },
  ]);
});

test("a route with no answer left fails the test naming the route", async () => {
  const fake = await startGoogle();
  google = fake;

  await expect(fake.fetch(CHANNELS)).rejects.toThrow(
    `The fake Google has no answer for GET ${CHANNELS} #0.`,
  );
});
