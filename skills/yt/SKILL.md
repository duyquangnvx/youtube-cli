---
name: yt
description: "Manage the user's YouTube Channels with the `yt` CLI: sign a Channel in or out, list the signed-in Channels, and read a Channel's subscriber, Video and view counts. Use when a task touches one of the user's YouTube Channels, or when a `yt` command fails."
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
