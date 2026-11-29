import { CliError, defineResource } from "@duyquangnvx/agentcli";
import { z } from "zod";

import { Count } from "./numbers.ts";
import { videos } from "./videos.ts";
import { youtube } from "./youtube.ts";

const MY_CHANNEL = "channel==MINE";

const Amount = z.number().nonnegative();
export const IsoDate = z.iso.date();

const PlainRow = z.strictObject({
  views: Count,
  estimatedMinutesWatched: Count,
  averageViewDuration: Count,
  subscribersGained: Count,
  subscribersLost: Count,
  likes: Count,
  comments: Count,
  shares: Count,
});
type PlainRow = z.infer<typeof PlainRow>;

const Monetary = z.strictObject({
  estimatedRevenue: Amount,
  estimatedAdRevenue: Amount,
  cpm: Amount,
});
type Monetary = z.infer<typeof Monetary>;

const PLAIN_METRICS = Object.keys(PlainRow.shape).join(",");
const MONETARY_METRICS = [...Object.keys(PlainRow.shape), ...Object.keys(Monetary.shape)].join(",");

const DayRow = PlainRow.extend({ day: IsoDate });
const VideoRow = PlainRow.extend({ video: z.string().min(1) });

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

const TOTAL_ROWS: RowSchemas<PlainRow> = {
  plain: PlainRow,
  monetary: PlainRow.extend(Monetary.shape),
};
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

type Rows<P extends PlainRow> =
  | { readonly status: "reported"; readonly rows: readonly (P & Monetary)[] }
  | { readonly status: "notRequested" | "notMonetised"; readonly rows: readonly P[] };

const Forbidden = z.object({ reason: z.literal("forbidden") });

const isForbidden = (error: unknown): error is CliError =>
  error instanceof CliError &&
  error.code === "YOUTUBE_FORBIDDEN" &&
  Forbidden.safeParse(error.details).success;

type Query = Readonly<Record<string, string>>;

const Revenue = z
  .discriminatedUnion("status", [
    z.object({
      status: z
        .literal("reported")
        .describe(
          "YouTube answered figures, which may be zeros for a Channel that is not monetised; reported does not mean monetised",
        ),
      estimatedRevenue: Amount.describe("Estimated net revenue from every source, in USD"),
      estimatedAdRevenue: Amount.describe("Estimated net revenue from ads, in USD"),
      cpm: Amount.describe("Gross revenue per thousand ad impressions, in USD"),
    }),
    z.object({ status: z.literal("notRequested").describe("--revenue was not given") }),
    z.object({
      status: z
        .literal("notMonetised")
        .describe("YouTube refused the revenue figures with 403 forbidden"),
    }),
  ])
  .describe(
    "Not monetised is not told by zeros: YouTube may report zeros for a Channel that is not monetised. reported carries estimated revenue, ad revenue and CPM; notRequested without --revenue; notMonetised when YouTube refuses revenue with 403",
  );

export const Figures = z.object({
  views: Count.describe("Views"),
  watchTimeMinutes: Count.describe("Minutes watched"),
  averageViewDurationSeconds: Count.describe("Average length of a view, in seconds"),
  subscribersGained: Count.describe("Subscribers gained"),
  subscribersLost: Count.describe("Subscribers lost"),
  likes: Count.describe("Likes"),
  comments: Count.describe("Comments"),
  shares: Count.describe("Shares"),
  revenue: Revenue,
});
export type Figures = z.infer<typeof Figures>;

export const By = z.enum(["period", "day"]);
type By = z.infer<typeof By>;

const InsightRow = Figures.extend({
  day: IsoDate.nullable().describe("The day this row covers; null for a total of the period"),
});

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

const plainFiguresOf = (row: PlainRow): Omit<Figures, "revenue"> => ({
  views: row.views,
  watchTimeMinutes: row.estimatedMinutesWatched,
  averageViewDurationSeconds: row.averageViewDuration,
  subscribersGained: row.subscribersGained,
  subscribersLost: row.subscribersLost,
  likes: row.likes,
  comments: row.comments,
  shares: row.shares,
});

const figuresOf = <P extends PlainRow>(found: Rows<P>): readonly (readonly [P, Figures])[] => {
  if (found.status === "reported") {
    return found.rows.map((row) => [
      row,
      {
        ...plainFiguresOf(row),
        revenue: {
          status: "reported",
          estimatedRevenue: row.estimatedRevenue,
          estimatedAdRevenue: row.estimatedAdRevenue,
          cpm: row.cpm,
        },
      },
    ]);
  }
  const { status } = found;
  return found.rows.map((row) => [row, { ...plainFiguresOf(row), revenue: { status } }]);
};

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
  readonly count: number;
}

export interface Insights {
  readonly report: (request: ReportRequest) => Promise<InsightReport>;
  readonly top: (request: TopRequest) => Promise<readonly TopVideo[]>;
}

export const insights = defineResource({
  uses: { youtube, videos },
  create: (ctx): Insights => {
    const read = async <P extends PlainRow>(
      query: Query,
      schemas: RowSchemas<P>,
      revenue: boolean,
    ): Promise<Rows<P>> => {
      const plain = () =>
        ctx.youtube.report(
          { ids: MY_CHANNEL, ...query, metrics: PLAIN_METRICS },
          tableOf(schemas.plain),
        );
      if (!revenue) return { status: "notRequested", rows: await plain() };
      try {
        const rows = await ctx.youtube.report(
          { ids: MY_CHANNEL, ...query, metrics: MONETARY_METRICS },
          tableOf(schemas.monetary),
        );
        return { status: "reported", rows };
      } catch (error) {
        if (!isForbidden(error)) throw error;
        try {
          return { status: "notMonetised", rows: await plain() };
        } catch (plainError) {
          ctx.log(`The same query without revenue failed too: ${String(plainError)}`);
          throw error;
        }
      }
    };

    return {
      report: async ({ from, to, by, revenue, video }) => {
        const period = {
          startDate: from,
          endDate: to,
          ...(video === undefined ? {} : { filters: `video==${video}` }),
        };
        if (by === "day") {
          const days = await read({ ...period, dimensions: "day", sort: "day" }, DAY_ROWS, revenue);
          return {
            from,
            to,
            by,
            rows: figuresOf(days).map(([row, figures]) => ({ day: row.day, ...figures })),
          };
        }
        const found = await read(period, TOTAL_ROWS, revenue);
        const total = found.rows.length === 0 ? { ...found, rows: [NOTHING] } : found;
        return {
          from,
          to,
          by,
          rows: figuresOf(total).map(([, figures]) => ({ day: null, ...figures })),
        };
      },
      top: async ({ from, to, sort, count, revenue }) => {
        const ranked = figuresOf(
          await read(
            {
              startDate: from,
              endDate: to,
              dimensions: "video",
              sort: SORT_OF[sort],
              maxResults: String(count),
            },
            VIDEO_ROWS,
            revenue,
          ),
        );
        const found = await ctx.videos.findMany(ranked.map(([row]) => row.video));
        const titles = new Map<string, string>(found.map((video) => [video.id, video.title]));
        return ranked.map(([row, figures]) => ({
          videoId: row.video,
          title: titles.get(row.video) ?? null,
          ...figures,
        }));
      },
    };
  },
});
