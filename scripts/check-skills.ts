import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";

import { normalizePackagePath } from "@duyquangnvx/agentcli";

import { parse } from "yaml";
import { z } from "zod";

const SKILLS_DIR = ".agents/skills";
const PACKAGE_JSON = "package.json";
const DESCRIPTION_LIMIT = 1024;
const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

const declaredSkillsSchema = z.object({
  agentcli: z.object({ skills: z.array(z.string()).optional() }).optional(),
});

const frontmatterSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1).max(DESCRIPTION_LIMIT),
});

function parseYaml(block: string): { ok: true; data: unknown } | { ok: false; reason: string } {
  try {
    return { ok: true, data: parse(block) };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error ? (error.message.split("\n")[0] ?? "") : String(error),
    };
  }
}

function skillProblems(folder: string): string[] {
  const name = basename(folder);
  const doc = `${folder}/SKILL.md`;
  if (!existsSync(doc)) {
    return [
      `${doc}: missing; every folder in ${SKILLS_DIR}/ and in ${PACKAGE_JSON}'s agentcli.skills is a skill`,
    ];
  }
  const block = FRONTMATTER.exec(readFileSync(doc, "utf8"))?.[1];
  if (block === undefined)
    return [`${doc}: expected YAML frontmatter between --- lines at the top`];
  const yaml = parseYaml(block);
  if (!yaml.ok) {
    return [
      `${doc}: frontmatter is not valid YAML (${yaml.reason}); quote a value that contains ": "`,
    ];
  }
  const parsed = frontmatterSchema.safeParse(yaml.data);
  if (!parsed.success) {
    return parsed.error.issues.map(
      (issue) => `${doc}: frontmatter ${issue.path.join(".")} ${issue.message}`,
    );
  }
  return parsed.data.name === name
    ? []
    : [`${doc}: frontmatter name is "${parsed.data.name}", expected "${name}", the folder name`];
}

const repoSkills = existsSync(SKILLS_DIR)
  ? readdirSync(SKILLS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${SKILLS_DIR}/${entry.name}`)
  : [];

const manifest = declaredSkillsSchema.safeParse(JSON.parse(readFileSync(PACKAGE_JSON, "utf8")));
const manifestProblems = manifest.success
  ? []
  : [`${PACKAGE_JSON}: expected agentcli.skills to be a list of folder paths`];
const declaredSkills = manifest.data?.agentcli?.skills?.map(normalizePackagePath) ?? [];

const skills = [...new Set([...repoSkills, ...declaredSkills])].toSorted();

const problems = [...manifestProblems, ...skills.flatMap(skillProblems)];
for (const problem of problems) process.stderr.write(`${problem}\n`);
process.exitCode = problems.length === 0 ? 0 : 1;
