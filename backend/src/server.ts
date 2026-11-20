import dotenv from "dotenv";
import mongoose from "mongoose";
import { pathToFileURL } from "node:url";

function redact(text: string) {
  let safe = text.replace(/(:\/\/)[^\s]*@/g, "$1[REDACTED]@");
  for (const [key, value] of Object.entries(process.env)) {
    if (value && /SECRET|PASSWORD|TOKEN|API_KEY/i.test(key)) safe = safe.split(value).join("[REDACTED]");
  }
  return safe;
}

export function reportStartupFailure(error: unknown) {
  const failure = error instanceof Error ? error : new Error(String(error));
  const details = failure as Error & { startupCategory?: string; rules?: string[]; databaseName?: string };
  if (details.startupCategory === "config") {
    console.error(`Startup failure [config]: ${details.rules?.join("; ") ?? "Invalid configuration"}`);
  } else if (details.startupCategory === "database") {
    console.error(redact(`Startup failure [database] (database: ${details.databaseName}): ${failure.name}: ${failure.message}`));
  } else {
    console.error(redact(`Startup failure [other]: ${failure.name}: ${failure.message}`));
    if (process.env.NODE_ENV !== "production" && failure.stack) console.error(redact(failure.stack));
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
    reportStartupFailure(error);
    process.exit(1);
  });
}
