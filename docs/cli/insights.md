# Insights

Insights are the figures YouTube reports about a Channel or a Video over a period. `yt` reads them from YouTube's Analytics API for the Channel that `--account` names. A period is two ISO dates, `--from` and `--to`, and both days count. YouTube's days run on Pacific Time, and its figures for the last two or three days are often still incomplete.

## Commands

| Call                                                                                          | What it answers                                               |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `yt insight channel --from <date> --to <date> [--by day] [--revenue]`                         | The Channel's figures for the period.                         |
| `yt insight video <id> --from <date> --to <date> [--by day] [--revenue]`                      | The same figures for one Video.                               |
| `yt insight top --from <date> --to <date> [--count n] [--sort views\|watch-time] [--revenue]` | The best Videos of the period, best first, with their titles. |

`insight channel` and `insight video` answer `{ from, to, by, rows }`.

- Without `--by day`, `rows` holds one total of the period, with `day: null`. A period with no activity gives one row of zeros.
- With `--by day`, `rows` holds one row per day, oldest first. A period with no data gives an empty list.

`insight top` answers a list of Videos. Each has `videoId`, `title` and the same figures; `title` is null when YouTube no longer lists the Video.

- `--count` defaults to 10 and goes from 1 to 50. A count outside it fails `INVALID_INPUT`.
- YouTube does not page this list: asked for the Videos after the first, it answers no rows. So `insight top` has no cursor.
- `--by day` does not apply to it.

Each row has `views`, `watchTimeMinutes`, `averageViewDurationSeconds`, `subscribersGained`, `subscribersLost`, `likes`, `comments`, `shares` and `revenue`.

## Revenue

`reported` does not mean the Channel is monetised. YouTube may answer a Channel that is not monetised with revenue figures of zero, as a live run showed. Those zeros look the same as a monetised Channel that earned nothing.

`revenue` is one of three:

| `revenue.status` | When                                                                                                     | Other fields                                                 |
| ---------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `reported`       | `--revenue` was given and YouTube answered figures. Zeros may come from a Channel that is not monetised. | `estimatedRevenue`, `estimatedAdRevenue`, `cpm`, all in USD. |
| `notRequested`   | `--revenue` was not given.                                                                               | None.                                                        |
| `notMonetised`   | YouTube refused the revenue figures with `403 forbidden`.                                                | None.                                                        |

On `403 forbidden`, `yt` asks once more without revenue. If that second query succeeds, the figures come back with `notMonetised`. If it fails too, the first `YOUTUBE_FORBIDDEN` (exit 5) stands. An answer with no rows is no rows: the period total is zeros, and a `--by day` list is empty.

## Errors

| Code            | Exit | What to do                                                                                                                                               |
| --------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INVALID_INPUT` | 2    | A date is not an ISO date such as `2026-11-01`, `--to` is before `--from`, or `--count` is not a whole number from 1 to 50. Nothing was sent to YouTube. |

YouTube's own refusals fail with the codes in [README.md](README.md).
