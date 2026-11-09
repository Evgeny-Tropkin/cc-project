import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.node.spec.ts",
  projects: [
    {
      name: "node",
      testMatch: "**/*.node.spec.ts",
    },
  ],
});
