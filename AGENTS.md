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

`yt` ships to npm as `@duyquangnvx/youtube-cli` with its skill in `skills/yt/` and the agent docs it points to in `docs/cli/`. When a change alters what a caller sees, update `docs/cli/` and the skill, and add a Changeset as [Release](#release) says.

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

## Release

`yt` releases from CI with Changesets through [duyquangnvx/workflows](https://github.com/duyquangnvx/workflows#readme), whose Conventions say what a Changeset holds and how a release, a Maintenance release and a Prerelease run.

- Each change a user of the package would notice comes with a Changeset, a file `.changeset/<name>.md` naming `"@duyquangnvx/youtube-cli"` with `minor` for an addition or a change and `patch` for a fix; its text is the CHANGELOG entry, in the style of `CHANGELOG.md`. A refactor or a test-only change gets none.
- Releases are tagged `vX.Y.Z`, as Changesets tags a single-package repo.
- Merging to `main` keeps a Version PR open; merging that PR publishes to npmjs.org once the user approves the `release` Environment. Never merge it or approve it yourself.
