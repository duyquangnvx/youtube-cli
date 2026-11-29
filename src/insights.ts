import { CliError, defineResource } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { youtube, type Youtube } from "./youtube.ts";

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
export const TOP_MAX = 50;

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

const MY_CHANNEL = "channel==MINE";

const tableOf = <T>(row: z.ZodType<T>): z.ZodType<readonly T[]> =>
  z
    .object({
      columnHeaders: z.array(z.object({ name: z.string() })),
      rows: z.array(z.array(z.union([z.string(), z.number()]))).default([]),
    })
    .transform(({ columnHeaders, rows }): unknown[] =>
      rows.map((cells) =>
        Object.fromEntries(columnHeaders.map(({ name }, index) => [name, cells[index]])),
      ),
    )
    .pipe(z.array(row));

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

type Rows<P extends PlainRow> =
  | { readonly revenue: true; readonly rows: readonly (P & Monetary)[] }
  | { readonly revenue: false; readonly reason: RevenueReason; readonly rows: readonly P[] };

const Forbidden = z.object({ reason: z.literal("forbidden") });

const isForbidden = (error: unknown): error is CliError =>
  error instanceof CliError &&
  error.code === "YOUTUBE_FORBIDDEN" &&
  Forbidden.safeParse(error.details).success;

type Query = Readonly<Record<string, string>>;

const Count = z.number().int().nonnegative();
const Amount = z.number().nonnegative();
const IsoDate = z.iso.date();

const Revenue = z.object({
  estimatedRevenue: Amount.describe("Estimated net revenue from every source, in USD"),
  estimatedAdRevenue: Amount.describe("Estimated net revenue from ads, in USD"),
  cpm: Amount.describe("Gross revenue per thousand ad impressions, in USD"),
});

export const Figures = z.object({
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
export type Figures = z.infer<typeof Figures>;

export const By = z.enum(["period", "day"]);
type By = z.infer<typeof By>;

const InsightRow = Figures.extend({
  day: IsoDate.nullable().describe("The day this row covers; null for a total of the period"),
});
type InsightRow = z.infer<typeof InsightRow>;

export const InsightReport = z.object({
  from: IsoDate.describe("First day of the period"),
  to: IsoDate.describe("Last day of the period"),
  by: By.describe("period for one total of the period, day for one row per day"),
  rows: z.array(InsightRow).describe("The total of the period, or one row per day, oldest first"),
});
export type InsightReport = z.infer<typeof InsightReport>;

export const TopVideo = Figures.extend({
  videoId: z.string().describe("The Video id"),
  title: z.string().nullable().describe("The Video's title; null when YouTube no longer lists it"),
});
type TopVideo = z.infer<typeof TopVideo>;

export const TopSort = z.enum(["views", "watch-time"]);
type TopSort = z.infer<typeof TopSort>;

const SORT_OF: Readonly<Record<TopSort, string>> = {
  views: "-views",
  "watch-time": "-estimatedMinutesWatched",
};

const VideoTitles = z.object({
  items: z
    .array(z.object({ id: z.string(), snippet: z.object({ title: z.string() }) }))
    .default([]),
});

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

const figuresOf = <P extends PlainRow>(rows: Rows<P>): readonly (readonly [P, Figures])[] =>
  rows.revenue
    ? rows.rows.map((row) => [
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
    : rows.rows.map((row) => [
        row,
        { ...plainFiguresOf(row), revenue: null, revenueReason: rows.reason },
      ]);

interface Period {
  readonly from: string;
  readonly to: string;
  readonly revenue: boolean;
}

interface ReportRequest extends Period {
  readonly by: By;
  readonly video?: string;
}

interface TopRequest extends Period {
  readonly sort: TopSort;
  readonly limit: number;
}

export interface Insights {
  readonly report: (request: ReportRequest) => Promise<InsightReport>;
  readonly top: (request: TopRequest) => Promise<readonly TopVideo[]>;
}

export const insights = defineResource({
  uses: { youtube },
  create: (ctx): Insights => {
    const api: Youtube = ctx.youtube;
    const read = async <P extends PlainRow>(
      query: Query,
      schemas: RowSchemas<P>,
      revenue: boolean,
    ): Promise<Rows<P>> => {
      const plain = () =>
        api.report({ ids: MY_CHANNEL, ...query, metrics: PLAIN_METRICS }, tableOf(schemas.plain));
      if (!revenue) return { revenue: false, reason: "notRequested", rows: await plain() };
      let rows: readonly (P & Monetary)[];
      try {
        rows = await api.report(
          { ids: MY_CHANNEL, ...query, metrics: MONETARY_METRICS },
          tableOf(schemas.monetary),
        );
      } catch (error) {
        if (!isForbidden(error)) throw error;
        try {
          return { revenue: false, reason: "notMonetised", rows: await plain() };
        } catch (plainError) {
          ctx.log(`The same query without revenue failed too: ${String(plainError)}`);
          throw error;
        }
      }
      if (rows.length > 0) return { revenue: true, rows };
      const plainRows = await plain();
      return plainRows.length > 0
        ? { revenue: false, reason: "notMonetised", rows: plainRows }
        : { revenue: true, rows: [] };
    };

    return {
      report: async ({ from, to, by, revenue, video }) => {
        const found = await read(
          {
            startDate: from,
            endDate: to,
            ...(by === "day" ? { dimensions: "day", sort: "day" } : {}),
            ...(video === undefined ? {} : { filters: `video==${video}` }),
          },
          DAY_ROWS,
          revenue,
        );
        const nothingInPeriod = by === "period" && found.rows.length === 0;
        const rows = figuresOf(
          nothingInPeriod
            ? found.revenue
              ? { revenue: true, rows: [NOTHING] }
              : { revenue: false, reason: found.reason, rows: [NOTHING] }
            : found,
        ).map(([row, figures]): InsightRow => ({ day: row.day ?? null, ...figures }));
        return { from, to, by, rows: [...rows] };
      },
      top: async ({ from, to, sort, limit, revenue }) => {
        const ranked = figuresOf(
          await read(
            {
              startDate: from,
              endDate: to,
              dimensions: "video",
              sort: SORT_OF[sort],
              maxResults: String(Math.min(limit, TOP_MAX)),
            },
            VIDEO_ROWS,
            revenue,
          ),
        );
        const ids = ranked.map(([row]) => row.video);
        const { items } =
          ids.length === 0
            ? { items: [] }
            : await api.get(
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
    };
  },
});
