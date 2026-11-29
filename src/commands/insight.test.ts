import { expect, test } from "vitest";

import { cli } from "../cli.ts";
import { googleError, tokenAnswer, type GoogleAnswer } from "../testing/google.ts";
import { REPORTS, report } from "../testing/insights.ts";
import { VIDEOS, videoList } from "../testing/videos.ts";
import { ALICE, signedIn, type SignedIn } from "../testing/signed-in.ts";

const PLAIN =
  "views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments,shares";
const MONETARY = `${PLAIN},estimatedRevenue,estimatedAdRevenue,cpm`;
const PLAIN_COLUMNS = PLAIN.split(",");
const MONETARY_COLUMNS = MONETARY.split(",");
const PERIOD = ["--from", "2026-11-01", "--to", "2026-11-28"];

const withReports = (...answers: readonly GoogleAnswer[]): Promise<SignedIn> =>
  signedIn(cli, [ALICE], { routes: { [`GET ${REPORTS}`]: answers } });

const reportQueries = (fake: SignedIn): Record<string, string>[] =>
  fake.requests
    .filter((request) => `${request.url.origin}${request.url.pathname}` === REPORTS)
    .map((request) => Object.fromEntries(request.url.searchParams));

const FIGURES = {
  views: 1500,
  watchTimeMinutes: 4200,
  averageViewDurationSeconds: 168,
  subscribersGained: 30,
  subscribersLost: 4,
  likes: 120,
  comments: 15,
  shares: 9,
};

test("insight channel reports the period's views, watch time, subscribers and engagement", async () => {
  const fake = await withReports(report(PLAIN_COLUMNS, [[1500, 4200, 168, 30, 4, 120, 15, 9]]));

  const { exitCode, data } = await cli.run(["insight", "channel", ...PERIOD], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    from: "2026-11-01",
    to: "2026-11-28",
    by: "period",
    rows: [{ day: null, ...FIGURES, revenue: { status: "notRequested" } }],
  });
  expect(reportQueries(fake)).toEqual([
    {
      ids: "channel==MINE",
      startDate: "2026-11-01",
      endDate: "2026-11-28",
      metrics: PLAIN,
    },
  ]);
  expect(fake.requests.at(-1)?.authorization).toBe(`Bearer ${fake.accessTokenOf(ALICE)}`);
});

const sentAfterSignIn = (fake: SignedIn): number => fake.requests.length;

test("insight channel --by day reports one row per day, oldest first", async () => {
  const fake = await withReports(
    report(
      ["day", ...PLAIN_COLUMNS],
      [
        ["2026-11-01", 700, 2000, 171, 10, 1, 50, 5, 4],
        ["2026-11-02", 800, 2200, 165, 20, 3, 70, 10, 5],
      ],
    ),
  );

  const { exitCode, data } = await cli.run(
    ["insight", "channel", ...PERIOD, "--by", "day"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    by: "day",
    rows: [
      {
        day: "2026-11-01",
        views: 700,
        watchTimeMinutes: 2000,
        shares: 4,
        revenue: { status: "notRequested" },
      },
      { day: "2026-11-02", views: 800, subscribersGained: 20, subscribersLost: 3 },
    ],
  });
  expect(reportQueries(fake)).toEqual([
    {
      ids: "channel==MINE",
      startDate: "2026-11-01",
      endDate: "2026-11-28",
      metrics: PLAIN,
      dimensions: "day",
      sort: "day",
    },
  ]);
});

test("insight channel reads each figure by its column name, whatever order Google answers in", async () => {
  const fake = await withReports(
    report(PLAIN_COLUMNS.toReversed(), [[9, 15, 120, 4, 30, 168, 4200, 1500]]),
  );

  const { data } = await cli.run(["insight", "channel", ...PERIOD], fake.options());

  expect(data).toMatchObject({ rows: [{ day: null, ...FIGURES }] });
});

test("a period with no rows from Google is a total of zeros", async () => {
  const fake = await withReports(report(PLAIN_COLUMNS, undefined));

  const { exitCode, data } = await cli.run(["insight", "channel", ...PERIOD], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    by: "period",
    rows: [
      { day: null, views: 0, watchTimeMinutes: 0, likes: 0, revenue: { status: "notRequested" } },
    ],
  });
});

test("--by day with no rows from Google is an empty series", async () => {
  const fake = await withReports(report(["day", ...PLAIN_COLUMNS], []));

  const { data } = await cli.run(["insight", "channel", ...PERIOD, "--by", "day"], fake.options());

  expect(data).toMatchObject({ by: "day", rows: [] });
});

test("a report row yt cannot read fails YOUTUBE_INVALID naming the call", async () => {
  const fake = await withReports(report(["views"], [["many"]]));

  const { exitCode, error } = await cli.run(["insight", "channel", ...PERIOD], fake.options());

  expect(exitCode).toBe(1);
  expect(error?.code).toBe("YOUTUBE_INVALID");
  expect(error?.message).toContain("GET /reports");
});

test.each([
  ["a fraction of a view", [], PLAIN_COLUMNS, [[1.5, 4200, 168, 30, 4, 120, 15, 9]]],
  ["negative likes", [], PLAIN_COLUMNS, [[1500, 4200, 168, 30, 4, -1, 15, 9]]],
  [
    "a day column in a total",
    [],
    ["day", ...PLAIN_COLUMNS],
    [["2026-11-01", 1, 1, 1, 0, 0, 0, 0, 0]],
  ],
  ["a day row without its day", ["--by", "day"], PLAIN_COLUMNS, [[1, 1, 1, 0, 0, 0, 0, 0]]],
  [
    "a day that is not an ISO date",
    ["--by", "day"],
    ["day", ...PLAIN_COLUMNS],
    [["Nov 1", 1, 1, 1, 0, 0, 0, 0, 0]],
  ],
] as const)(
  "a report with %s fails YOUTUBE_INVALID naming GET /reports",
  async (_case, flags, columns, rows) => {
    const fake = await withReports(report(columns, rows));

    const { exitCode, error } = await cli.run(
      ["insight", "channel", ...PERIOD, ...flags],
      fake.options(),
    );

    expect(exitCode).toBe(1);
    expect(error?.code).toBe("YOUTUBE_INVALID");
    expect(error?.message).toContain("GET /reports");
  },
);

test("insight video reports the same figures for one Video", async () => {
  const fake = await withReports(report(PLAIN_COLUMNS, [[1500, 4200, 168, 30, 4, 120, 15, 9]]));

  const { exitCode, data } = await cli.run(
    ["insight", "video", "vid-1", ...PERIOD],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual({
    from: "2026-11-01",
    to: "2026-11-28",
    by: "period",
    rows: [{ day: null, ...FIGURES, revenue: { status: "notRequested" } }],
  });
  expect(reportQueries(fake)).toEqual([
    {
      ids: "channel==MINE",
      startDate: "2026-11-01",
      endDate: "2026-11-28",
      metrics: PLAIN,
      filters: "video==vid-1",
    },
  ]);
});

test("insight video --by day reports one row per day for the Video", async () => {
  const fake = await withReports(
    report(["day", ...PLAIN_COLUMNS], [["2026-11-03", 40, 90, 135, 1, 0, 3, 0, 1]]),
  );

  const { data } = await cli.run(
    ["insight", "video", "vid-1", ...PERIOD, "--by", "day"],
    fake.options(),
  );

  expect(data).toMatchObject({ by: "day", rows: [{ day: "2026-11-03", views: 40, likes: 3 }] });
  expect(reportQueries(fake)).toEqual([
    expect.objectContaining({ dimensions: "day", sort: "day", filters: "video==vid-1" }),
  ]);
});

test.each([
  ["a malformed --from", ["--from", "11/01/2026", "--to", "2026-11-28"]],
  ["a day that does not exist", ["--from", "2026-02-30", "--to", "2026-03-02"]],
  ["a --to before --from", ["--from", "2026-11-28", "--to", "2026-11-01"]],
])("%s fails INVALID_INPUT before any request", async (_case, range) => {
  const fake = await withReports();
  const sent = sentAfterSignIn(fake);

  for (const command of [
    ["insight", "channel"],
    ["insight", "video", "vid-1"],
    ["insight", "top"],
  ]) {
    const { exitCode, error } = await cli.run([...command, ...range], fake.options());

    expect(exitCode).toBe(2);
    expect(error?.code).toBe("INVALID_INPUT");
  }
  expect(fake.requests).toHaveLength(sent);
});

test("a period of a single day is valid", async () => {
  const fake = await withReports(report(PLAIN_COLUMNS, [[1, 1, 60, 0, 0, 0, 0, 0]]));

  const { exitCode } = await cli.run(
    ["insight", "channel", "--from", "2026-11-28", "--to", "2026-11-28"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
});

test("--revenue on a monetised Channel adds estimated revenue, ad revenue and CPM", async () => {
  const fake = await withReports(
    report(MONETARY_COLUMNS, [[1500, 4200, 168, 30, 4, 120, 15, 9, 12.34, 10.5, 3.21]]),
  );

  const { exitCode, data } = await cli.run(
    ["insight", "channel", ...PERIOD, "--revenue"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    rows: [
      {
        ...FIGURES,
        revenue: {
          status: "reported",
          estimatedRevenue: 12.34,
          estimatedAdRevenue: 10.5,
          cpm: 3.21,
        },
      },
    ],
  });
  expect(reportQueries(fake).map((query) => query.metrics)).toEqual([MONETARY]);
});

test("--revenue --by day gives each day its revenue", async () => {
  const fake = await withReports(
    report(
      ["day", ...MONETARY_COLUMNS],
      [
        ["2026-11-01", 700, 2000, 171, 10, 1, 50, 5, 4, 5.5, 5, 3],
        ["2026-11-02", 800, 2200, 165, 20, 3, 70, 10, 5, 6.84, 5.5, 3.4],
      ],
    ),
  );

  const { data } = await cli.run(
    ["insight", "channel", ...PERIOD, "--by", "day", "--revenue"],
    fake.options(),
  );

  expect(data).toMatchObject({
    rows: [
      { day: "2026-11-01", revenue: { status: "reported", estimatedRevenue: 5.5 } },
      { day: "2026-11-02", revenue: { estimatedRevenue: 6.84, cpm: 3.4 } },
    ],
  });
});

const forbidden = googleError({
  httpCode: 403,
  reason: "forbidden",
  message: "Forbidden",
  domain: "global",
});

test("--revenue on a Channel Google answers 403 forbidden for gives the figures with revenue notMonetised", async () => {
  const fake = await withReports(
    forbidden,
    report(PLAIN_COLUMNS, [[1500, 4200, 168, 30, 4, 120, 15, 9]]),
  );

  const { exitCode, data } = await cli.run(
    ["insight", "channel", ...PERIOD, "--revenue"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    rows: [{ ...FIGURES, revenue: { status: "notMonetised" } }],
  });
  expect(reportQueries(fake).map((query) => query.metrics)).toEqual([MONETARY, PLAIN]);
});

test("when the query without revenue is refused too, the forbidden error stands", async () => {
  const fake = await withReports(forbidden, forbidden);

  const { exitCode, error } = await cli.run(
    ["insight", "video", "vid-1", ...PERIOD, "--revenue"],
    fake.options(),
  );

  expect(exitCode).toBe(5);
  expect(error).toMatchObject({
    code: "YOUTUBE_FORBIDDEN",
    details: { httpCode: 403, reason: "forbidden" },
  });
  expect(reportQueries(fake).map((query) => query.metrics)).toEqual([MONETARY, PLAIN]);
});

test("when the query without revenue fails another way, the forbidden error still stands", async () => {
  const fake = await withReports(
    forbidden,
    googleError({ httpCode: 403, reason: "quotaExceeded", message: "Quota spent." }),
  );

  const { error, stderr } = await cli.run(
    ["insight", "channel", ...PERIOD, "--revenue"],
    fake.options(),
  );

  expect(error).toMatchObject({ code: "YOUTUBE_FORBIDDEN", details: { reason: "forbidden" } });
  expect(stderr).toContain("quotaExceeded");
});

test("a refusal of the revenue query other than forbidden fails as it is, without a second query", async () => {
  const fake = await withReports(
    googleError({ httpCode: 403, reason: "quotaExceeded", message: "Quota spent." }),
  );

  const { exitCode, error } = await cli.run(
    ["insight", "channel", ...PERIOD, "--revenue"],
    fake.options(),
  );

  expect(exitCode).toBe(4);
  expect(error?.code).toBe("QUOTA_EXCEEDED");
  expect(reportQueries(fake)).toHaveLength(1);
});

test("a revenue query Google answers with no rows is no rows: a period total of zeros, reported, from one query", async () => {
  const fake = await withReports(report(MONETARY_COLUMNS, []));

  const { data } = await cli.run(["insight", "channel", ...PERIOD, "--revenue"], fake.options());

  expect(data).toMatchObject({
    rows: [
      {
        views: 0,
        revenue: { status: "reported", estimatedRevenue: 0, estimatedAdRevenue: 0, cpm: 0 },
      },
    ],
  });
  expect(reportQueries(fake).map((query) => query.metrics)).toEqual([MONETARY]);
});

test("YouTube's revenue zeros are reported as they are, as YouTube may answer them for a Channel that is not monetised", async () => {
  const fake = await withReports(
    report(MONETARY_COLUMNS, [[85, 1058, 1075, 0, 0, 0, 1, 0, 0, 0, 0]]),
  );

  const { data } = await cli.run(["insight", "channel", ...PERIOD, "--revenue"], fake.options());

  expect(data).toMatchObject({
    rows: [
      {
        views: 85,
        revenue: { status: "reported", estimatedRevenue: 0, estimatedAdRevenue: 0, cpm: 0 },
      },
    ],
  });
});

const TOP_COLUMNS = ["video", ...PLAIN_COLUMNS];

const withTop = (
  reports: readonly GoogleAnswer[],
  ...titles: readonly GoogleAnswer[]
): Promise<SignedIn> =>
  signedIn(cli, [ALICE], {
    routes: { [`GET ${REPORTS}`]: reports, [`GET ${VIDEOS}`]: titles },
  });

test("insight top lists the most viewed Videos, best first, with their titles", async () => {
  const fake = await withTop(
    [
      report(TOP_COLUMNS, [
        ["vid-2", 900, 2500, 166, 12, 1, 80, 9, 5],
        ["vid-1", 600, 1700, 170, 18, 3, 40, 6, 4],
      ]),
    ],
    videoList({ id: "vid-1", title: "Chapter 1" }, { id: "vid-2", title: "Chapter 2" }),
  );

  const { exitCode, data } = await cli.run(["insight", "top", ...PERIOD], fake.options());

  expect(exitCode).toBe(0);
  expect(data).toMatchObject([
    {
      videoId: "vid-2",
      title: "Chapter 2",
      views: 900,
      watchTimeMinutes: 2500,
      revenue: { status: "notRequested" },
    },
    { videoId: "vid-1", title: "Chapter 1", views: 600, subscribersGained: 18 },
  ]);
  expect(reportQueries(fake)).toEqual([
    {
      ids: "channel==MINE",
      startDate: "2026-11-01",
      endDate: "2026-11-28",
      metrics: PLAIN,
      dimensions: "video",
      sort: "-views",
      maxResults: "10",
    },
  ]);
  const titles = fake.requests.at(-1);
  expect(`${titles?.url.origin}${titles?.url.pathname}`).toBe(VIDEOS);
  expect(titles?.url.searchParams.get("id")).toBe("vid-2,vid-1");
});

test("insight top --sort watch-time ranks by minutes watched", async () => {
  const fake = await withTop([report(TOP_COLUMNS, [])]);

  const { exitCode, data } = await cli.run(
    ["insight", "top", ...PERIOD, "--sort", "watch-time"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(data).toEqual([]);
  expect(reportQueries(fake)).toEqual([
    expect.objectContaining({ sort: "-estimatedMinutesWatched" }),
  ]);
  expect(fake.requests.some((request) => request.url.pathname.endsWith("/videos"))).toBe(false);
});

test("insight top --count asks YouTube for that many Videos in one list, with no cursor", async () => {
  const fake = await withTop(
    [
      report(TOP_COLUMNS, [
        ["vid-2", 900, 2500, 166, 12, 1, 80, 9, 5],
        ["vid-1", 600, 1700, 170, 18, 3, 40, 6, 4],
      ]),
    ],
    videoList({ id: "vid-1", title: "Chapter 1" }),
  );

  const { data, stderr } = await cli.run(
    ["insight", "top", ...PERIOD, "--count", "2"],
    fake.options(),
  );

  expect(data).toMatchObject([
    { videoId: "vid-2", title: null },
    { videoId: "vid-1", title: "Chapter 1" },
  ]);
  expect(reportQueries(fake)).toEqual([expect.objectContaining({ maxResults: "2" })]);
  expect(reportQueries(fake)[0]).not.toHaveProperty("startIndex");
  expect(stderr).not.toContain('"next"');
});

test("insight top --count 50 is the most yt asks for", async () => {
  const fake = await withTop([report(TOP_COLUMNS, [])]);

  const { exitCode } = await cli.run(
    ["insight", "top", ...PERIOD, "--count", "50"],
    fake.options(),
  );

  expect(exitCode).toBe(0);
  expect(reportQueries(fake)).toEqual([expect.objectContaining({ maxResults: "50" })]);
});

test.each(["0", "51", "2.5"])(
  "insight top --count %s fails INVALID_INPUT before any request",
  async (count) => {
    const fake = await withTop([]);
    const sent = sentAfterSignIn(fake);

    const { exitCode, error } = await cli.run(
      ["insight", "top", ...PERIOD, "--count", count],
      fake.options(),
    );

    expect(exitCode).toBe(2);
    expect(error?.code).toBe("INVALID_INPUT");
    expect(fake.requests).toHaveLength(sent);
  },
);

test("insight top --revenue gives each Video its revenue on a monetised Channel", async () => {
  const fake = await withTop(
    [
      report(
        ["video", ...MONETARY_COLUMNS],
        [["vid-2", 900, 2500, 166, 12, 1, 80, 9, 5, 4.2, 3.9, 2.8]],
      ),
    ],
    videoList({ id: "vid-2", title: "Chapter 2" }),
  );

  const { data } = await cli.run(["insight", "top", ...PERIOD, "--revenue"], fake.options());

  expect(data).toMatchObject([
    {
      videoId: "vid-2",
      revenue: { status: "reported", estimatedRevenue: 4.2, estimatedAdRevenue: 3.9, cpm: 2.8 },
    },
  ]);
});

test("insight top --revenue on a Channel YouTube refuses revenue for lists the Videos as notMonetised", async () => {
  const fake = await withTop(
    [forbidden, report(TOP_COLUMNS, [["vid-2", 900, 2500, 166, 12, 1, 80, 9, 5]])],
    videoList({ id: "vid-2", title: "Chapter 2" }),
  );

  const { data } = await cli.run(["insight", "top", ...PERIOD, "--revenue"], fake.options());

  expect(data).toMatchObject([{ videoId: "vid-2", revenue: { status: "notMonetised" } }]);
});

test("a 401 from the Analytics API refreshes the token, and the re-run sends the fresh one", async () => {
  const fake = await signedIn(cli, [ALICE], {
    tokens: [tokenAnswer({ accessToken: "ya29.fresh" })],
    routes: {
      [`GET ${REPORTS}`]: [
        googleError({ httpCode: 401, reason: "authError", message: "Invalid Credentials" }),
        report(PLAIN_COLUMNS, [[1500, 4200, 168, 30, 4, 120, 15, 9]]),
      ],
    },
  });

  const rejected = await cli.run(["insight", "channel", ...PERIOD], fake.options());
  const rerun = await cli.run(["insight", "channel", ...PERIOD], fake.options());

  expect(rejected.error?.code).toBe("TOKEN_REJECTED");
  expect(rerun.exitCode).toBe(0);
  expect(fake.requests.at(-1)?.authorization).toBe("Bearer ya29.fresh");
});

test("on a terminal insight channel prints the period and its figures as text", async () => {
  const fake = await withReports(
    report(MONETARY_COLUMNS, [[1500, 4200, 168, 30, 4, 120, 15, 9, 12.34, 10.5, 3.21]]),
  );

  const { stdout } = await cli.run(["insight", "channel", ...PERIOD, "--revenue"], {
    ...fake.options(),
    isTTY: true,
  });

  expect(stdout.trimEnd()).toBe(
    "2026-11-01 to 2026-11-28\n1,500 views · 4,200 minutes watched · 2:48 average view · +30/-4 subscribers · 120 likes · 15 comments · 9 shares · $12.34 revenue, $10.50 from ads, $3.21 CPM",
  );
});

test("on a terminal a Channel that is not monetised reads as such", async () => {
  const fake = await withReports(
    forbidden,
    report(["day", ...PLAIN_COLUMNS], [["2026-11-01", 7, 20, 171, 1, 0, 5, 0, 0]]),
  );

  const { stdout } = await cli.run(["insight", "channel", ...PERIOD, "--by", "day", "--revenue"], {
    ...fake.options(),
    isTTY: true,
  });

  expect(stdout).toContain("2026-11-01: 7 views");
  expect(stdout).toContain("no revenue: not monetised");
});

test("on a terminal an average view of 75 minutes reads 1:15:00", async () => {
  const fake = await withReports(report(PLAIN_COLUMNS, [[2, 150, 4500, 0, 0, 0, 0, 0]]));

  const { stdout } = await cli.run(["insight", "channel", ...PERIOD], {
    ...fake.options(),
    isTTY: true,
  });

  expect(stdout).toContain("1:15:00 average view");
});
