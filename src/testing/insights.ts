import type { GoogleAnswer } from "./google.ts";

export const REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports";

const DIMENSIONS = new Set(["day", "video"]);
const INTEGER_COLUMNS = new Set([
  "views",
  "estimatedMinutesWatched",
  "averageViewDuration",
  "subscribersGained",
  "subscribersLost",
  "likes",
  "comments",
  "shares",
]);

type Cell = string | number;

export const report = (
  columns: readonly string[],
  rows: readonly (readonly Cell[])[] | undefined,
): GoogleAnswer => ({
  body: {
    kind: "youtubeAnalytics#resultTable",
    columnHeaders: columns.map((name) => ({
      name,
      columnType: DIMENSIONS.has(name) ? "DIMENSION" : "METRIC",
      dataType: DIMENSIONS.has(name) ? "STRING" : INTEGER_COLUMNS.has(name) ? "INTEGER" : "FLOAT",
    })),
    ...(rows === undefined ? {} : { rows }),
  },
});
