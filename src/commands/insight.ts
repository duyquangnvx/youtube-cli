import { defineCommand } from "@duyquangnvx/agentcli";
import { z } from "zod";

import {
  By,
  InsightReport,
  insights,
  TOP_MAX,
  TopSort,
  TopVideo,
  type Figures,
} from "../insights.ts";

const SECONDS_PER_MINUTE = 60;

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
const byFlag = By.default("period").describe(
  "period for one total of the period, day for one row per day",
);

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
  description: `List the Videos with the most views or watch time over a period, best first, with each one's Insights; at most ${TOP_MAX}, in one page.`,
  input: z
    .object({
      ...period,
      sort: TopSort.default("views").describe("Rank by views or by minutes watched"),
      revenue: revenueFlag,
    })
    .refine(inOrder, INVERTED),
  output: z.array(TopVideo),
  list: { limit: 10 },
  uses: { insights },
  errors: {
    INSIGHT_CURSOR_INVALID: {
      exit: "usage",
      description:
        "insight top answers in one page and hands back no cursor, as YouTube does not page its top Videos.",
    },
  },
  examples: [{ input: { from: "2026-11-01", to: "2026-11-28", sort: "views", revenue: false } }],
  run: async ({ cursor, ...request }, ctx) => {
    if (cursor !== undefined) {
      throw ctx.fail(
        "INSIGHT_CURSOR_INVALID",
        `insight top hands back no cursor, so "${cursor}" is not one.`,
        { hint: `Leave --cursor out, and raise --limit, up to ${TOP_MAX}, for more Videos.` },
      );
    }
    return [...(await ctx.insights.top(request))];
  },
  render: (videos) =>
    videos
      .map((entry) => `${entry.title ?? "(no title)"} (${entry.videoId})\n  ${figuresLine(entry)}`)
      .join("\n"),
});

export const insightCommands = { channel, video, top };
