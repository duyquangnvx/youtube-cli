import { RuleTester } from "oxlint/plugins-dev";
import { describe, it } from "vitest";
import rule from "./no-process-env.js";

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

ruleTester.run("no-process-env", rule, {
  valid: [
    { code: "const port = process.env.PORT;", filename: "/repo/src/env.ts" },
    {
      code: "import { env } from './env.ts'; const port = env.PORT;",
      filename: "/repo/src/server.ts",
    },
  ],
  invalid: [
    {
      code: "const port = process.env.PORT;",
      filename: "/repo/src/server.ts",
      errors: [{ messageId: "direct" }],
    },
  ],
});
