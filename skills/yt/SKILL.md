---
name: yt
description: "Manage the user's YouTube Channels with the `yt` CLI: upload, schedule, edit and delete Videos, an audiobook's chapters included; keep Playlists in order; read, answer and moderate Comments; read a Channel's or a Video's Insights; sign a Channel in. Use when a task touches one of the user's YouTube Channels, or when a `yt` command fails."
allowed-tools: Bash(yt --version) Read(//**/node_modules/@duyquangnvx/youtube-cli/docs/cli/**) Read(//**/node_modules/@duyquangnvx/youtube-cli/CHANGELOG.md)
---

# yt

!`yt --version 2>&1 || echo "yt: not installed"`

Before any other `yt` command, read the folder the `docs` field above names, starting with its `README.md`: it holds the steps to follow and what to do on each error. If the line above shows as a command rather than its output, run `yt --version` yourself.

If that says yt is not installed, or names no docs folder, run `npx -y --@duyquangnvx:registry=https://registry.npmjs.org/ @duyquangnvx/youtube-cli@latest setup`, which installs the CLI and this Skill; a bare `npx yt` runs whatever npm package holds the name. When a sandbox refuses it, ask the user to type that line with `!`. Under nvm each Node has its own global packages, so when the user says it is installed, ask which Node their terminal runs.

When asked what is new in `yt`, or after `yt update`, read the file the `changelog` field above names.

## Two rules before anything else

- What `yt` writes reaches the Channel's viewers. Preview each write with `--dry-run`, show the user exactly what it will upload, change, reply, moderate or delete, and run it only after they approve.
- Tokens stay in the user's terminal and the OS credential store. Signing in happens in the user's own browser, never in the chat.

## Commands

<!-- Name every command as an inline `yt <command>` span, and only commands that exist: src/ship.test.ts checks this table against `yt --schema`. -->

The docs folder's `README.md` sends each task to its page and lists the workflows.

| Task                                   | Commands                                                                                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Sign a Channel in or out, list them    | `yt auth login`, `yt auth status`, `yt auth logout`                                                     |
| Read a Channel's counts                | `yt channel get`                                                                                        |
| Find and read Videos                   | `yt video list`, `yt video get`                                                                         |
| Upload or schedule a Video             | `yt video upload`                                                                                       |
| Edit, re-thumbnail or delete a Video   | `yt video update`, `yt video thumbnail set`, `yt video delete`                                          |
| Manage Playlists                       | `yt playlist list`, `yt playlist get`, `yt playlist create`, `yt playlist update`, `yt playlist delete` |
| Put Videos in a Playlist, reorder them | `yt playlist item add`, `yt playlist item move`, `yt playlist item remove`                              |
| Read Comments, Held Comments, replies  | `yt comment list`, `yt comment replies`                                                                 |
| Answer, moderate or delete Comments    | `yt comment reply`, `yt comment moderate`, `yt comment delete`                                          |
| Report Insights                        | `yt insight channel`, `yt insight video`, `yt insight top`                                              |
| Install or upgrade `yt` and this Skill | `yt setup`, `yt update`                                                                                 |
