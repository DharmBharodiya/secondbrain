import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { availableParallelism } from "node:os";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "jsdom",
    // One jsdom worker per CPU starves the tests of CPU time, so leave half free on large machines.
    maxWorkers: Math.min(8, Math.max(1, availableParallelism() - 1)),
  },
});
