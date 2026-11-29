import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "lint/rules/**/*.test.js"],
    env: { TZ: "Asia/Ho_Chi_Minh" },
  },
});
