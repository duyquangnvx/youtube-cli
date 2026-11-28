---
status: accepted
---

# YouTube APIs are called as REST over ctx.fetch, not through googleapis

`yt` calls the YouTube Data and Analytics APIs, resumable upload included, with agentcli's `ctx.fetch` and parses each response with a zod schema, as `fb` does with the Graph API. `@googleapis/youtube` and `@googleapis/youtubeanalytics` bring generated types and an upload helper, but they authenticate through `google-auth-library` and send through `gaxios` with their own retries, which bypasses agentcli's token store and refresh, its 429/503 mapping to `UNAVAILABLE`, and the `fetch` a test replaces with a fake Google; their compile-time types still leave every response to be validated at the boundary.
