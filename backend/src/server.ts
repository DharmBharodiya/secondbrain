import dotenv from "dotenv";
import mongoose from "mongoose";
import { getLogger, safeText } from "./logger.js";
import { pathToFileURL } from "node:url";

export function reportStartupFailure(error: unknown) {
  const failure = error instanceof Error ? error : new Error(String(error));
  const details = failure as Error & { startupCategory?: string; rules?: string[]; databaseName?: string };
  if (details.startupCategory === "config") {
    getLogger().error({ category: "config" }, `Startup failure [config]: ${details.rules?.join("; ") ?? "Invalid configuration"}`);
  } else if (details.startupCategory === "database") {
    getLogger().error({ category: "database", databaseName: details.databaseName }, safeText(`Startup failure [database] (database: ${details.databaseName}): ${failure.name}: ${failure.message}`));
  } else {
    getLogger().error({ category: "other" }, safeText(`Startup failure [other]: ${failure.name}: ${failure.message}`));
    if (process.env.NODE_ENV !== "production" && failure.stack) getLogger().error(safeText(failure.stack));
  }
}

export async function startServer() {
  dotenv.config({ quiet: true });
  // Import configuration and consumers after dotenv has loaded startup settings.
  const { env } = await import("./config/env.js");
  const { connectDb } = await import("./db.js");
  const { buildApp } = await import("./app.js");
  try {
    await connectDb();
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    const databaseName = env.MONGODB_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?#]+)/)?.[1] ?? "unknown";
    throw Object.assign(failure, { startupCategory: "database", databaseName });
  }
  const worker = env.WORKER_ENABLED ? new (await import("./jobs/queue.js")).Worker({}) : undefined;
  const server = buildApp().listen(env.PORT);
  worker?.start();

  const shutdown = () => {
    process.removeListener("SIGINT", shutdown);
    process.removeListener("SIGTERM", shutdown);
    server.close(() => {
      if (worker) void worker.stop().then(() => mongoose.disconnect());
      else void mongoose.disconnect();
    });
    // Stop new claims immediately while HTTP requests drain.
    void worker?.stop();
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  startServer().catch((error: unknown) => {
    reportStartupFailure(error);
    process.exit(1);
  });
}
