import { defineConfig } from "@playwright/test";
export default defineConfig({
  workers: 1,
  timeout: 18000,
  use: {
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
});
