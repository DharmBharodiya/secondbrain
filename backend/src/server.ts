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
  if (!env.GEMINI_API_KEY) getLogger().warn({ category: "config" }, "GEMINI_API_KEY is not set: Ask is unavailable and search matches words only.");
  try {
    await connectDb();
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error));
    const databaseName = env.MONGODB_URI.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?#]+)/)?.[1] ?? "unknown";
    throw Object.assign(failure, { startupCategory: "database", databaseName });
  }
  let worker: import("./jobs/queue.js").Worker | undefined;
  if (env.WORKER_ENABLED) {
    const { Worker } = await import("./jobs/queue.js");
    const { enrichContent, reconcileEnrichment } = await import("./enrichment/handler.js");
    const { sweepEnrichment, ensureEnrichmentSweep } = await import("./jobs/enrichmentSweep.js");
    const { embedContent, embedLibrary, purgeEmbeddings } = await import("./modules/search/embeddings.js");
    const { extractColors } = await import("./modules/colors/job.js");
    const { convertImageLink } = await import("./modules/images/job.js");
    const { deleteAccount } = await import("./modules/account/deletion.js");
    const { retryAssetDeletion } = await import("./utils/assets.js");
    await ensureEnrichmentSweep();
    worker = new Worker({ "enrich-content": enrichContent, "sweep-enrichment": sweepEnrichment, "embed-content": payload => embedContent(payload),
      "embed-library": embedLibrary, "purge-embeddings": purgeEmbeddings, "extract-colors": extractColors, "convert-image-link": convertImageLink, "delete-account": deleteAccount,
      "delete-asset": payload => retryAssetDeletion(payload) }, { onSettled: reconcileEnrichment });
  }
  const server = buildApp().listen(env.PORT);
  worker?.start();

  const shutdown = () => {
    process.removeListener("SIGINT", shutdown);
    process.removeListener("SIGTERM", shutdown);
    // Stop claiming immediately; share one bounded drain while HTTP requests finish.
    const draining = worker?.stop();
    server.close(() => {
      if (draining) void draining.then(completed => {
        if (!completed) getLogger().warn("Job worker shutdown timed out; lease recovery will retry unfinished work.");
        return mongoose.disconnect();
      });
      else void mongoose.disconnect();
    });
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
