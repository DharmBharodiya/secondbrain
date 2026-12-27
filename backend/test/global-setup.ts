import { fileURLToPath } from "node:url";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext { mongoUri: string }
}

export default async function setup(project: TestProject) {
  // Tests use the prepared binary and never download one.
  process.env.MONGOMS_RUNTIME_DOWNLOAD = "false";
  const { MongoMemoryServer } = await import("mongodb-memory-server");
  const mongo = await MongoMemoryServer.create({
    binary: { downloadDir: fileURLToPath(new URL("../.cache/mongodb-binaries/", import.meta.url)) },
  });
  project.provide("mongoUri", mongo.getUri());
  return async () => { await mongo.stop(); };
}
