import type { GoogleAnswer } from "./google.ts";

export const REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports";
export const VIDEOS = "https://www.googleapis.com/youtube/v3/videos";

const DIMENSIONS = new Set(["day", "video"]);
const TEXT_COLUMNS = new Set(["day", "video"]);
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
      dataType: TEXT_COLUMNS.has(name) ? "STRING" : INTEGER_COLUMNS.has(name) ? "INTEGER" : "FLOAT",
    })),
    ...(rows === undefined ? {} : { rows }),
  },
});

export const videoTitles = (...videos: readonly (readonly [string, string])[]): GoogleAnswer => ({
  body: {
    kind: "youtube#videoListResponse",
    pageInfo: { totalResults: videos.length, resultsPerPage: videos.length },
    items: videos.map(([id, title]) => ({ kind: "youtube#video", id, snippet: { title } })),
  },
});
