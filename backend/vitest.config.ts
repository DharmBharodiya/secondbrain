import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    setupFiles: ["test/setup-env.ts"],
    // Files are isolated by process and database. More workers than this only compete for CPU.
    maxWorkers: 4,
    hookTimeout: 120_000,
  },
});
