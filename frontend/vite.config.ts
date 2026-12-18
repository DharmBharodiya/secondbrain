import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ command, mode }) => {
  if (command === "build" && mode === "production" && !loadEnv(mode, process.cwd(), "VITE_").VITE_API_URL?.trim()) {
    throw new Error("VITE_API_URL is required for production builds. Set it to the backend URL including /api/v1.");
  }
  return {
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  };
});
