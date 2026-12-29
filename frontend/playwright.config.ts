import { defineConfig } from "@playwright/test";

const port = 4179;
const origin = `http://127.0.0.1:${port}`;
const output = ".cache/e2e-dist";

export default defineConfig({
  testDir: "e2e",
  outputDir: ".cache/e2e-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL: origin, browserName: "chromium", timezoneId: "UTC", trace: "retain-on-failure" },
  // A production build served as static files. The API address is this same server, where e2e/mockApi.ts answers every request.
  webServer: {
    command: `npx vite build --outDir ${output} && npx vite preview --outDir ${output} --host 127.0.0.1 --port ${port} --strictPort`,
    url: origin,
    env: { VITE_API_URL: `${origin}/api/v1` },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
