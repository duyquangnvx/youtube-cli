import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import {
  By,
  InsightReport,
  insights,
  IsoDate,
  TopSort,
  TopVideo,
  type Figures,
} from "../insights.ts";
import { counted, SECONDS_PER_MINUTE } from "../numbers.ts";

const TOP_COUNT_DEFAULT = 10;
const TOP_COUNT_MAX = 50;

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
  .describe(
    "Add estimated revenue, ad revenue and CPM; a Channel that is not monetised may get zeros, or notMonetised when YouTube refuses",
  );
const byFlag = By.default("period").describe(
  "period for one total of the period, day for one row per day",
);

const dollars = (amount: number): string => `$${amount.toFixed(2)}`;
const duration = (seconds: number): string => {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / SECONDS_PER_MINUTE)}:${String(whole % SECONDS_PER_MINUTE).padStart(2, "0")}`;
};

const revenueText = ({ revenue }: Figures): readonly string[] => {
  switch (revenue.status) {
    case "reported":
      return [
        `${dollars(revenue.estimatedRevenue)} revenue, ${dollars(revenue.estimatedAdRevenue)} from ads, ${dollars(revenue.cpm)} CPM`,
      ];
    case "notMonetised":
      return ["no revenue: not monetised"];
    case "notRequested":
      return [];
  }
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
  uses: { insights },
  examples: [
    { input: { from: "2026-11-01", to: "2026-11-28", by: "period", revenue: false } },
    {
      description: "One row per day, with revenue",
      input: { from: "2026-11-01", to: "2026-11-07", by: "day", revenue: true },
    },
  ],
  run: (input, ctx) => ctx.insights.report(input),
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
  uses: { insights },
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
  run: (input, ctx) => ctx.insights.report(input),
  render: renderReport,
});

const top = defineCommand({
  description: `List the ${TOP_COUNT_DEFAULT} (or --count, up to ${TOP_COUNT_MAX}) Videos with the most views or watch time over a period, best first, with each one's Insights; YouTube does not page this list.`,
  input: z
    .object({
      ...period,
      sort: TopSort.default("views").describe("Rank by views or by minutes watched"),
      count: z
        .int()
        .min(1)
        .max(TOP_COUNT_MAX)
        .default(TOP_COUNT_DEFAULT)
        .describe(
          `How many Videos, 1 to ${TOP_COUNT_MAX}; yt's cap, so their titles take one videos.list call`,
        ),
      revenue: revenueFlag,
    })
    .refine(inOrder, INVERTED),
  output: z.array(TopVideo),
  uses: { insights },
  examples: [
    {
      input: { from: "2026-11-01", to: "2026-11-28", sort: "views", count: 10, revenue: false },
    },
  ],
  run: async (request, ctx) => [...(await ctx.insights.top(request))],
  render: (videos) =>
    videos
      .map((entry) => `${entry.title ?? "(no title)"} (${entry.videoId})\n  ${figuresLine(entry)}`)
      .join("\n"),
});

export const insightCommands = { channel, video, top };
