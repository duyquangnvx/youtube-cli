# Agent instructions

`yt` is a personal CLI, built on agentcli, that an agent uses to manage the user's YouTube Channels through the YouTube Data and Analytics APIs. The spec is duyquangnvx/issues#163.

## Project status

Greenfield with no deployments or users: change code directly. Breaking changes are welcome; no feature flags, shims, or backward compatibility.

## Commands

- `pnpm check`: the merge gate, which the pre-commit hook and CI also run. Its last line is the verdict, `RESULT: PASS` or `RESULT: FAIL (<failed checks>)`; it must pass before work is done.
- `pnpm check:fast`: typecheck and lint, for a quick pass while working.
- `pnpm test <file>`: run one test file.
- `pnpm fix`: format and apply safe lint fixes.
- `pnpm build`: compile `src/` to `dist/`, which the published `yt` bin runs.

## Docs for yt's callers

`yt` ships to npm as `@duyquangnvx/youtube-cli` with its skill in `skills/yt/` and the agent docs it points to in `docs/cli/`. When a change alters what a caller sees, update `docs/cli/` and the skill, and add a line under `## Unreleased` in `CHANGELOG.md`.

## Coding standards

Follow [CODING_STANDARDS.md](CODING_STANDARDS.md).

<!-- BEGIN:agentcli-agent-rules -->

# agentcli

This project builds CLIs with `@duyquangnvx/agentcli`, which may differ from what you remember. Before writing code that uses it, read `node_modules/@duyquangnvx/agentcli/docs/index.md` and the page it lists for the task. Trust those pages over memory.
<!-- END:agentcli-agent-rules -->

## Autonomy

B: The user approves the spec; a change merges once it has evidence and a review with no findings, and the user reviews a sample.

## Agent skills

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Verify

- `node src/main.ts <command> [flags]`: runs `yt` as an agent calls it; piped output is JSON on stdout, a failure's Error Line is the last stderr line, and `echo $?` gives its Exit Class. `--help`, `--schema` and `--version` describe it.
- `pnpm test`: runs the Vitest suite, where commands run in-process through `cli.run` against the fake Google in `src/testing/google.ts`.
- Live runs against real Google cover only each command's main path, to save the 10,000 units of daily quota; error paths are proven against the fake Google. Write and destructive commands run live only on the test Channel `@yt-cli-test` (`UCIpMqdDWfTjZ93sa7T2lqCQ`); read commands may run live on any Channel.

<!-- BEGIN:@duyquangnvx/release -->

## Release

This repo releases with `@duyquangnvx/release`. Each release rewrites this section, so edit outside its markers only.

- Log each change a user of the package would notice under `## Unreleased` in `CHANGELOG.md`, in the format its opening paragraph states. A refactor or a test-only change gets no entry.
- A release that changes a skill on a Skill Hub names the skill's update line in its `CHANGELOG.md` section, under `### Upgrade from` where the format has one.
- To release, bump `version` in `package.json`, run `pnpm release`, and follow what it prints. A rerun finishes a run that stopped; `--dry-run` changes nothing.
- Only the user can approve a Device Approval on a Skill Hub, or release to npmjs.org (it needs their own terminal): hand them the link and code the run prints, or ask them to run it.
- A fix for an older Line releases from `release/<line>`, which must bump `@duyquangnvx/release` first.
- Setup, options, lockstep, maintenance releases, registries and Skill Hubs: the installed [README.md](node_modules/@duyquangnvx/release/README.md). After bumping `@duyquangnvx/release`, its [CHANGELOG.md](node_modules/@duyquangnvx/release/CHANGELOG.md) says what `scripts/release.ts` must change.

<!-- END:@duyquangnvx/release -->
