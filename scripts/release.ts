import { release } from "@duyquangnvx/release";

process.exitCode = await release({
  smoke: { files: ["skills/yt/SKILL.md", "docs/cli/README.md"] },
});
