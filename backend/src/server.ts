import dotenv from "dotenv";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";

export async function startServer() {
  dotenv.config({ quiet: true });
  // Import configuration and consumers after dotenv has loaded startup settings.
  const { env } = await import("./config/env.js");
  const { connectDb } = await import("./db.js");
  const { buildApp } = await import("./app.js");
  await connectDb();
  const server = buildApp().listen(env.PORT);

  const shutdown = () => {
    process.removeListener("SIGINT", shutdown);
    process.removeListener("SIGTERM", shutdown);
    server.close(() => { void mongoose.disconnect(); });
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  startServer().catch((error: unknown) => {
    console.error(error instanceof Error && error.message.startsWith("Invalid environment variables:")
      ? error.message : "Backend startup failed.");
    process.exit(1);
  });
}
