import { CliError, defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { youtube, type Youtube } from "../youtube.ts";

const PLAIN_METRICS = [
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "subscribersGained",
  "subscribersLost",
  "likes",
  "comments",
  "shares",
].join(",");
const MONETARY_METRICS = `${PLAIN_METRICS},estimatedRevenue,estimatedAdRevenue,cpm`;
const TOP_MAX = 50;
const SECONDS_PER_MINUTE = 60;

const PlainRow = z.object({
  views: z.number(),
  estimatedMinutesWatched: z.number(),
  averageViewDuration: z.number(),
  subscribersGained: z.number(),
  subscribersLost: z.number(),
  likes: z.number(),
  comments: z.number(),
  shares: z.number(),
});
type PlainRow = z.infer<typeof PlainRow>;

const Monetary = z.object({
  estimatedRevenue: z.number(),
  estimatedAdRevenue: z.number(),
  cpm: z.number(),
});
type Monetary = z.infer<typeof Monetary>;

const DayRow = PlainRow.extend({ day: z.string().optional() });
const VideoRow = PlainRow.extend({ video: z.string() });

interface RowSchemas<P extends PlainRow> {
  readonly plain: z.ZodType<P>;
  readonly monetary: z.ZodType<P & Monetary>;
}

const DAY_ROWS: RowSchemas<z.infer<typeof DayRow>> = {
  plain: DayRow,
  monetary: DayRow.extend(Monetary.shape),
};
const VIDEO_ROWS: RowSchemas<z.infer<typeof VideoRow>> = {
  plain: VideoRow,
  monetary: VideoRow.extend(Monetary.shape),
};

const NOTHING: PlainRow & Monetary = {
  views: 0,
  estimatedMinutesWatched: 0,
  averageViewDuration: 0,
  subscribersGained: 0,
  subscribersLost: 0,
  likes: 0,
  comments: 0,
  shares: 0,
  estimatedRevenue: 0,
  estimatedAdRevenue: 0,
  cpm: 0,
};

const RevenueReason = z.enum(["notRequested", "notMonetised"]);
type RevenueReason = z.infer<typeof RevenueReason>;

type Insights<P extends PlainRow> =
  | { readonly revenue: true; readonly rows: readonly (P & Monetary)[] }
  | { readonly revenue: false; readonly reason: RevenueReason; readonly rows: readonly P[] };

const Forbidden = z.object({ reason: z.literal("forbidden") });

const isForbidden = (error: unknown): error is CliError =>
  error instanceof CliError &&
  error.code === "YOUTUBE_FORBIDDEN" &&
  Forbidden.safeParse(error.details).success;

type Query = Readonly<Record<string, string>>;
type Log = (message: string) => void;

const readInsights = async <P extends PlainRow>(
  api: Youtube,
  query: Query,
  schemas: RowSchemas<P>,
  revenue: boolean,
  log: Log,
): Promise<Insights<P>> => {
  const plain = () => api.report({ ...query, metrics: PLAIN_METRICS }, schemas.plain);
  if (!revenue) return { revenue: false, reason: "notRequested", rows: await plain() };
  let rows: readonly (P & Monetary)[];
  try {
    rows = await api.report({ ...query, metrics: MONETARY_METRICS }, schemas.monetary);
  } catch (error) {
    if (!isForbidden(error)) throw error;
    try {
      return { revenue: false, reason: "notMonetised", rows: await plain() };
    } catch (plainError) {
      log(`The same query without revenue failed too: ${String(plainError)}`);
      throw error;
    }
  }
  if (rows.length > 0) return { revenue: true, rows };
  const plainRows = await plain();
  return plainRows.length > 0
    ? { revenue: false, reason: "notMonetised", rows: plainRows }
    : { revenue: true, rows: [] };
};

const Count = z.number().int().nonnegative();
const Amount = z.number().nonnegative();

const Revenue = z.object({
  estimatedRevenue: Amount.describe("Estimated net revenue from every source, in USD"),
  estimatedAdRevenue: Amount.describe("Estimated net revenue from ads, in USD"),
  cpm: Amount.describe("Gross revenue per thousand ad impressions, in USD"),
});

const Figures = z.object({
  views: Count.describe("Views"),
  watchTimeMinutes: Amount.describe("Minutes watched"),
  averageViewDurationSeconds: Amount.describe("Average length of a view, in seconds"),
  subscribersGained: Count.describe("Subscribers gained"),
  subscribersLost: Count.describe("Subscribers lost"),
  likes: Count.describe("Likes"),
  comments: Count.describe("Comments"),
  shares: Count.describe("Shares"),
  revenue: Revenue.nullable().describe(
    "Estimated revenue, ad revenue and CPM; null without --revenue or for a Channel that is not monetised",
  ),
  revenueReason: RevenueReason.nullable().describe(
    "Why revenue is null: notRequested without --revenue, notMonetised for a Channel outside the Partner Program; null when revenue is given",
  ),
});
type Figures = z.infer<typeof Figures>;

const plainFiguresOf = (row: PlainRow) => ({
  views: row.views,
  watchTimeMinutes: row.estimatedMinutesWatched,
  averageViewDurationSeconds: row.averageViewDuration,
  subscribersGained: row.subscribersGained,
  subscribersLost: row.subscribersLost,
  likes: row.likes,
  comments: row.comments,
  shares: row.shares,
});

const figuresOf = <P extends PlainRow>(insights: Insights<P>): readonly (readonly [P, Figures])[] =>
  insights.revenue
    ? insights.rows.map((row) => [
        row,
        {
          ...plainFiguresOf(row),
          revenue: {
            estimatedRevenue: row.estimatedRevenue,
            estimatedAdRevenue: row.estimatedAdRevenue,
            cpm: row.cpm,
          },
          revenueReason: null,
        },
      ])
    : insights.rows.map((row) => [
        row,
        { ...plainFiguresOf(row), revenue: null, revenueReason: insights.reason },
      ]);

const IsoDate = z.iso.date();
const period = {
  from: IsoDate.describe("First day of the period, as an ISO date such as 2026-11-01"),
  to: IsoDate.describe("Last day of the period, as an ISO date, on or after --from"),
};
const inOrder = ({ from, to }: { readonly from: string; readonly to: string }): boolean =>
  from <= to;
const INVERTED = { message: "--to must be on or after --from", path: ["to"] };
const revenueFlag = z
  .boolean()
  .default(false)
  .describe("Add estimated revenue, ad revenue and CPM, for a monetised Channel");
const By = z.enum(["period", "day"]);
const byFlag = By.default("period").describe(
  "period for one total of the period, day for one row per day",
);

const InsightRow = Figures.extend({
  day: IsoDate.nullable().describe("The day this row covers; null for a total of the period"),
});
type InsightRow = z.infer<typeof InsightRow>;

const InsightReport = z.object({
  from: IsoDate.describe("First day of the period"),
  to: IsoDate.describe("Last day of the period"),
  by: By.describe("period for one total of the period, day for one row per day"),
  rows: z.array(InsightRow).describe("The total of the period, or one row per day, oldest first"),
});
type InsightReport = z.infer<typeof InsightReport>;

interface PeriodInput {
  readonly from: string;
  readonly to: string;
  readonly by: z.infer<typeof By>;
  readonly revenue: boolean;
}

const insightReport = async (
  api: Youtube,
  { from, to, by, revenue }: PeriodInput,
  filters: Query,
  log: Log,
): Promise<InsightReport> => {
  const query = {
    startDate: from,
    endDate: to,
    ...(by === "day" ? { dimensions: "day", sort: "day" } : {}),
    ...filters,
  };
  const insights = await readInsights(api, query, DAY_ROWS, revenue, log);
  const nothingInPeriod = by === "period" && insights.rows.length === 0;
  const rows = figuresOf(
    nothingInPeriod
      ? insights.revenue
        ? { revenue: true, rows: [NOTHING] }
        : { revenue: false, reason: insights.reason, rows: [NOTHING] }
      : insights,
  ).map(([row, figures]): InsightRow => ({ day: row.day ?? null, ...figures }));
  return { from, to, by, rows: [...rows] };
};

const counted = (count: number, noun: string): string => `${count.toLocaleString("en-US")} ${noun}`;
const dollars = (amount: number): string => `$${amount.toFixed(2)}`;
const duration = (seconds: number): string => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / SECONDS_PER_MINUTE)}:${String(whole % SECONDS_PER_MINUTE).padStart(2, "0")}`;
};

const revenueText = (figures: Figures): readonly string[] => {
  if (figures.revenue !== null) {
    const { estimatedRevenue, estimatedAdRevenue, cpm } = figures.revenue;
    return [
      `${dollars(estimatedRevenue)} revenue, ${dollars(estimatedAdRevenue)} from ads, ${dollars(cpm)} CPM`,
    ];
  }
  return figures.revenueReason === "notMonetised" ? ["no revenue: not monetised"] : [];
};

const figuresLine = (figures: Figures): string =>
  [
    counted(figures.views, "views"),
    counted(Math.round(figures.watchTimeMinutes), "minutes watched"),
    `${duration(figures.averageViewDurationSeconds)} average view`,
    `+${figures.subscribersGained}/-${figures.subscribersLost} subscribers`,
    counted(figures.likes, "likes"),
    counted(figures.comments, "comments"),
    counted(figures.shares, "shares"),
    ...revenueText(figures),
  ].join(" · ");

const renderReport = (report: InsightReport): string =>
  [
    `${report.from} to ${report.to}`,
    ...report.rows.map((row) => `${row.day === null ? "" : `${row.day}: `}${figuresLine(row)}`),
  ].join("\n");

const channel = defineCommand({
  description:
    "Report a Channel's views, watch time, average view duration, subscribers gained and lost, likes, comments and shares over a period, as one total or one row per day.",
  input: z.object({ ...period, by: byFlag, revenue: revenueFlag }).refine(inOrder, INVERTED),
  output: InsightReport,
  uses: { youtube },
  examples: [
    { input: { from: "2026-11-01", to: "2026-11-28", by: "period", revenue: false } },
    {
      description: "One row per day, with revenue",
      input: { from: "2026-11-01", to: "2026-11-07", by: "day", revenue: true },
    },
  ],
  run: (input, ctx) => insightReport(ctx.youtube, input, {}, (message) => ctx.log(message)),
  render: renderReport,
});

const video = defineCommand({
  description:
    "Report one Video's views, watch time, average view duration, subscribers gained and lost, likes, comments and shares over a period, as one total or one row per day.",
  input: z
    .object({
      video: z.string().min(1).describe("The Video id"),
      ...period,
      by: byFlag,
      revenue: revenueFlag,
    })
    .refine(inOrder, INVERTED),
  output: InsightReport,
  positionals: ["video"],
  uses: { youtube },
  examples: [
    {
      input: {
        video: "dQw4w9WgXcQ",
        from: "2026-11-01",
        to: "2026-11-28",
        by: "period",
        revenue: false,
      },
    },
  ],
  run: ({ video: id, ...input }, ctx) =>
    insightReport(ctx.youtube, input, { filters: `video==${id}` }, (message) => ctx.log(message)),
  render: renderReport,
});

const SORT_OF = { views: "-views", "watch-time": "-estimatedMinutesWatched" } as const;

const VideoTitles = z.object({
  items: z
    .array(z.object({ id: z.string(), snippet: z.object({ title: z.string() }) }))
    .default([]),
});

const TopVideo = Figures.extend({
  videoId: z.string().describe("The Video id"),
  title: z.string().nullable().describe("The Video's title; null when YouTube no longer lists it"),
});

const top = defineCommand({
  description:
    "List the Videos with the most views or watch time over a period, best first, with each one's Insights; at most 50, in one page.",
  input: z
    .object({
      ...period,
      sort: z
        .enum(["views", "watch-time"])
        .default("views")
        .describe("Rank by views or by minutes watched"),
      revenue: revenueFlag,
    })
    .refine(inOrder, INVERTED),
  output: z.array(TopVideo),
  list: { limit: 10 },
  uses: { youtube },
  errors: {
    INSIGHT_CURSOR_INVALID: {
      exit: "usage",
      description:
        "insight top answers in one page and hands back no cursor, as YouTube does not page its top Videos.",
    },
  },
  examples: [{ input: { from: "2026-11-01", to: "2026-11-28", sort: "views", revenue: false } }],
  run: async ({ from, to, sort, revenue, limit, cursor }, ctx) => {
    if (cursor !== undefined) {
      throw ctx.fail(
        "INSIGHT_CURSOR_INVALID",
        `insight top hands back no cursor, so "${cursor}" is not one.`,
        { hint: `Leave --cursor out, and raise --limit, up to ${TOP_MAX}, for more Videos.` },
      );
    }
    const insights = await readInsights(
      ctx.youtube,
      {
        startDate: from,
        endDate: to,
        dimensions: "video",
        sort: SORT_OF[sort],
        maxResults: String(Math.min(limit, TOP_MAX)),
      },
      VIDEO_ROWS,
      revenue,
      (message) => ctx.log(message),
    );
    const ranked = figuresOf(insights);
    const ids = ranked.map(([row]) => row.video);
    const { items } =
      ids.length === 0
        ? { items: [] }
        : await ctx.youtube.get(
            { path: "/videos", query: { part: "snippet", id: ids.join(",") } },
            VideoTitles,
          );
    const titles = new Map(items.map((item) => [item.id, item.snippet.title]));
    return ranked.map(([row, figures]) => ({
      videoId: row.video,
      title: titles.get(row.video) ?? null,
      ...figures,
    }));
  },
  render: (videos) =>
    videos
      .map((entry) => `${entry.title ?? "(no title)"} (${entry.videoId})\n  ${figuresLine(entry)}`)
      .join("\n"),
});

export const insightCommands = { channel, video, top };
