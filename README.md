# yt

A personal CLI an agent uses to manage the user's YouTube Channels through the YouTube Data and Analytics APIs: upload and schedule Videos, keep Playlists in order, answer and moderate Comments, and read Insights. Built on [`@duyquangnvx/agentcli`](https://www.npmjs.com/package/@duyquangnvx/agentcli).

## Install

Needs Node 24 or later (26 recommended).

```sh
npx -y --@duyquangnvx:registry=https://registry.npmjs.org/ @duyquangnvx/youtube-cli@latest setup
```

This installs `yt` globally and places its `yt` skill in `~/.agents/skills`, linked into Claude Code's skills folder. `yt update` upgrades both.

## Develop

Commands, the merge gate and how to verify a change are in [AGENTS.md](AGENTS.md). The CLI's docs for agents are in [docs/cli/](docs/cli/) and its skill in [skills/yt/](skills/yt/).

Agent instructions are in [AGENTS.md](AGENTS.md); domain terms in [GLOSSARY.md](GLOSSARY.md); decisions in [docs/adr/](docs/adr/).
