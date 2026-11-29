---
status: accepted
---

# Google's request and resource shapes live in one module per resource, not in commands

Each YouTube resource `yt` works with (Playlists, Videos, Comments, Insights, uploads) has one module that builds its requests (path, `part`, query, body) and parses its answers into `yt`'s own types. Commands call that module's operations, such as `playlists.find(id)`, `playlists.create(fields)` or `playlists.replace(id, edits)`, and never see a path, a `part` string or a Google resource. The `youtube` Resource stays the shared transport underneath: the bearer token and its refresh, the mapping of Google's reasons to Error Codes, JSON in and out, and paging by page token.

Spec #163 first described the `youtube` module as "one call taking the Channel, a request and a response schema". With commands building those requests, every new command re-encoded Google's shapes, and `playlist update --dry-run` printed Google's raw snippet to the agent. Putting each resource's shapes in its own module keeps a change to Google's API in one place, and keeps plan output to what an agent should read.

## Consequences

- A command's plan, output and `--dry-run` hold only `yt`'s types. A Google field that must round-trip unchanged, such as the parts an update re-sends whole, stays inside the resource module.
- Tests still go through `cli.run` with the fake Google only. A resource module gets no tests of its own.
