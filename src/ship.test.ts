import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { replace } from "@duyquangnvx/agentcli";
import {
  npm,
  setupLineOf,
  skillHeaderOf,
  skillIssues,
  type NpmRun,
} from "@duyquangnvx/agentcli/setup";
import { afterEach, beforeEach, expect, test } from "vitest";

import { cli } from "./cli.ts";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const PACKAGE = "@duyquangnvx/youtube-cli";
const LATEST = "0.1.0";

let home: string;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "yt-setup-"));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

const fakeRegistry =
  (prefix: string): NpmRun =>
  async (args) => {
    const [verb, , spec, field] = args;
    if (verb === "view" && spec === `${PACKAGE}@latest` && field === "version")
      return { code: 0, stdout: `${LATEST}\n`, stderr: "" };
    if (verb === "view" && spec === `${PACKAGE}@${LATEST}` && field === "agentcli")
      return { code: 0, stdout: JSON.stringify({ skills: ["skills/yt"] }), stderr: "" };
    if (verb === "exec") return { code: 0, stdout: `${prefix}\n`, stderr: "" };
    return { code: 1, stdout: "", stderr: `The fake npm has no answer for npm ${args.join(" ")}` };
  };

test("the declared Skill can be installed", () => {
  expect(skillIssues(packageDir)).toEqual([]);
});

test("the README gives the Setup Line", async () => {
  const line = setupLineOf(cli);

  expect(line).toBe(
    `npx -y --@duyquangnvx:registry=https://registry.npmjs.org/ ${PACKAGE}@latest setup`,
  );
  expect(await readFile(new URL("../README.md", import.meta.url), "utf8")).toContain(line);
});

test("the Skill holds the Skill Header of this agentcli", async () => {
  const { frontmatter, body } = skillHeaderOf(cli);
  const skill = await readFile(new URL("../skills/yt/SKILL.md", import.meta.url), "utf8");

  expect(skill).toContain(`\n${frontmatter}\n---\n`);
  expect(skill).toContain(body);
});

const COMMAND_SPAN = /`yt ([^`]+)`/gu;
const COMMAND_WORD = /^[a-z]+$/u;

const readSkill = (): Promise<string> =>
  readFile(new URL("../skills/yt/SKILL.md", import.meta.url), "utf8");

const schemaCommands = (): string[] => cli.schema().commands.map((command) => command.command);

const commandsNamedIn = (skill: string): string[] =>
  [...skill.matchAll(COMMAND_SPAN)].flatMap((match) => {
    const words = (match[1] ?? "").split(" ");
    const end = words.findIndex((word) => !COMMAND_WORD.test(word));
    const command = words.slice(0, end === -1 ? words.length : end).join(" ");
    return command === "" ? [] : [command];
  });

test("the Skill names every command in --schema as `yt <command>`", async () => {
  const named = new Set(commandsNamedIn(await readSkill()));

  expect(schemaCommands().filter((command) => !named.has(command))).toEqual([]);
});

test("every `yt <command>` the Skill names is a command in --schema", async () => {
  const commands = new Set(schemaCommands());

  expect(commandsNamedIn(await readSkill()).filter((command) => !commands.has(command))).toEqual(
    [],
  );
});

test("setup --dry-run plans to copy the yt Skill into the agents' skill folders", async () => {
  const prefix = join(home, "npm-global");
  const claudeConfig = join(home, ".claude");

  const { exitCode, data } = await cli.run(["setup", "--dry-run"], {
    env: { HOME: home, XDG_CONFIG_HOME: join(home, ".config"), CLAUDE_CONFIG_DIR: claudeConfig },
    resources: [replace(npm, fakeRegistry(prefix))],
  });

  expect(exitCode).toBe(0);
  expect(data).toMatchObject({
    package: PACKAGE,
    skills: {
      add: [
        {
          name: "yt",
          copy: join(home, ".agents", "skills", "yt"),
          links: [join(claudeConfig, "skills", "yt")],
        },
      ],
    },
  });
});
