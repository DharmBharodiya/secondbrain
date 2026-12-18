import dotenv from "dotenv";
import mongoose from "mongoose";
import { runMigrations } from "../src/migrations/runner.js";
import { migrations } from "../src/migrations/index.js";

const args = process.argv.slice(2);
const action = args[0];
try {
  if (action !== "status" && action !== "up" && action !== "down") throw new Error("Expected status, up or down");
  const flags = args.slice(1);
  let confirmDb: string | undefined;
  let dryRun = false;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] === "--dry-run") dryRun = true;
    else if (flags[i] === "--confirm-db" && flags[i + 1]) confirmDb = flags[++i];
    else throw new Error("Unknown or incomplete migration option");
  }
  dotenv.config({ quiet: true });
  const uri = process.env.MONGODB_URI;
  const name = uri?.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?#]+)/)?.[1];
  if (!uri || !name) throw new Error("MONGODB_URI must include a database name");
  const databaseName = decodeURIComponent(name);
  console.log(`Database: ${databaseName}`);
  // Refuse writes before opening a database connection; never load application models.
  if (action !== "status" && !dryRun && confirmDb !== databaseName) {
    console.error(`Writing requires --confirm-db ${databaseName}`);
    throw new Error("Database confirmation mismatch");
  }
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  await runMigrations(mongoose.connection.db!, migrations, { action, dryRun, logDatabase: false, log: line => console.log(line), ...(confirmDb === undefined ? {} : { confirmDb }) });
} catch {
  // Driver/URI errors can include credentials. CLI diagnostics intentionally contain no raw errors.
  console.error("Migration failed. Check database access, confirmation, and the reported preflight counts. No URI is logged.");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
