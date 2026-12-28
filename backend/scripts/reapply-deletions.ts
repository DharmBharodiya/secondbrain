import dotenv from "dotenv";
import mongoose from "mongoose";
import { reapplyDeletions } from "../src/modules/account/reapply.js";

// Dry run unless --confirm-db names the database.
const args = process.argv.slice(2);
try {
  if (args.length && (args.length !== 2 || args[0] !== "--confirm-db" || !args[1])) {
    console.error("The only option is --confirm-db <database name>");
    throw new Error("Unknown or incomplete option");
  }
  const confirmDb = args[1];
  dotenv.config({ quiet: true });
  const uri = process.env.MONGODB_URI;
  const name = uri?.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?#]+)/)?.[1];
  if (!uri || !name) throw new Error("MONGODB_URI must include a database name");
  const databaseName = decodeURIComponent(name);
  console.log(`Database: ${databaseName}`);
  if (confirmDb !== undefined && confirmDb !== databaseName) {
    console.error(`Writing requires --confirm-db ${databaseName}`);
    throw new Error("Database confirmation mismatch");
  }
  const write = confirmDb !== undefined;
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
  await reapplyDeletions(mongoose.connection.db!, { write, log: line => console.log(line) });
  console.log(write ? "Start the API with its worker enabled. It deletes the data of closed accounts, starting within about ten minutes."
    : `Dry run: nothing was changed. To write, add --confirm-db ${databaseName}`);
} catch {
  // Driver/URI errors can include credentials, so raw errors are never printed.
  console.error("Reapplying deletions failed. Check database access, confirmation and the lines above. No URI is logged.");
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
