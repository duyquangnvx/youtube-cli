# Insights

Insights are the figures YouTube reports about a Channel or a Video over a period. `yt` reads them from YouTube's Analytics API for the Channel `--account` names. Every period is two ISO dates, `--from` and `--to`, both included; YouTube's days run on Pacific Time, and its figures for the last two or three days are often still incomplete.

## Commands

| Call                                                                                          | What it answers                                               |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `yt insight channel --from <date> --to <date> [--by day] [--revenue]`                         | The Channel's figures for the period.                         |
| `yt insight video <id> --from <date> --to <date> [--by day] [--revenue]`                      | The same figures for one Video.                               |
| `yt insight top --from <date> --to <date> [--limit n] [--sort views\|watch-time] [--revenue]` | The best Videos of the period, best first, with their titles. |

`insight channel` and `insight video` answer `{ from, to, by, rows }`. Without `--by day`, `rows` holds one total of the period with `day: null`; a period with no activity is one row of zeros. With `--by day`, `rows` holds one row per day, oldest first, and a period with no data is an empty list.

`insight top` answers a list of Videos, each with `videoId`, `title` (null when YouTube no longer lists the Video) and the same figures. `--limit` defaults to 10 and goes up to 50. YouTube does not page its top Videos, so `insight top` hands back no cursor, and any `--cursor` fails `INSIGHT_CURSOR_INVALID` (exit 2). `--by day` does not apply to it.

Each row has `views`, `watchTimeMinutes`, `averageViewDurationSeconds`, `subscribersGained`, `subscribersLost`, `likes`, `comments`, `shares`, `revenue` and `revenueReason`.

## Revenue

`--revenue` adds `revenue: { estimatedRevenue, estimatedAdRevenue, cpm }` to each row, in USD. Without it, `revenue` is null and `revenueReason` is `notRequested`.

For a Channel outside the YouTube Partner Program, `--revenue` still answers: `revenue` is null and `revenueReason` is `notMonetised`. `yt` gets there when YouTube refuses the revenue figures with `403 forbidden`, or answers them with no rows while the same query without revenue has rows; it then asks once more without revenue. If that query fails too, the first `YOUTUBE_FORBIDDEN` (exit 5) stands. YouTube may also answer an unmonetised Channel with revenue figures of zero, which `yt` reports as they are.

## Errors

| Code                     | Exit | What to do                                                                                                 |
| ------------------------ | ---- | ---------------------------------------------------------------------------------------------------------- |
| `INVALID_INPUT`          | 2    | A date is not an ISO date such as `2026-11-01`, or `--to` is before `--from`. Nothing was sent to YouTube. |
| `INSIGHT_CURSOR_INVALID` | 2    | `insight top` was given `--cursor`. Leave it out, and raise `--limit` for more Videos.                     |

YouTube's own refusals fail with the codes in [README.md](README.md).
