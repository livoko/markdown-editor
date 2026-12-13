import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:14320";
export default defineConfig({
  testDir: "./tests",
  forbidOnly: true,
  reporter: "dot",
  workers: 2,
  use: { baseURL: url, locale: "zh-CN", viewport: { width: 1280, height: 820 } },
  projects: [
    { name: "chromium", use: { browserName: "chromium", channel: existsSync("/Applications/Google Chrome.app") ? "chrome" : undefined } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 14320 --strictPort",
    url,
    reuseExistingServer: false,
  },
});
