import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  reporter: [["html", { open: "never" }]],
  projects: [
    {
      name: "node",
      testMatch: "**/*.node.spec.ts",
    },
    {
      name: "browser",
      testMatch: "**/*.spec.ts",
      testIgnore: "**/*.node.spec.ts",
      use: {
        ...devices["Desktop Chrome"],
        baseURL: "http://localhost:3000",
      },
    },
  ],
  webServer: {
    command: "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
