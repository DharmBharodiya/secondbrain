import type { mongo } from "mongoose";
import { getLogger } from "../logger.js";
export type Db = mongo.Db;

export async function hasIndex(db: Db, collection: string, name: string) {
  if (!await db.listCollections({ name: collection }).hasNext()) return false;
  return (await db.collection(collection).indexes()).some(index => index.name === name);
}

export interface Migration {
  id: string;
  plan(db: Db, direction: "up" | "down"): Promise<Record<string, number>>;
  up(db: Db): Promise<void>;
  down(db: Db): Promise<void>;
}
interface Options {
  action: "status" | "up" | "down";
  dryRun?: boolean;
  /** Last migration to apply; later pending ones are left for another run. */
  to?: string;
  confirmDb?: string;
  log?: (line: string) => void;
  logDatabase?: boolean;
}

export async function runMigrations(db: Db, migrations: Migration[], options: Options) {
  const log = options.log ?? ((line: string) => getLogger().info(line));
  if (options.logDatabase !== false) log(`Database: ${db.databaseName}`);
  if (options.to !== undefined && options.action !== "up") throw new Error("--to only applies to up");
  const last = options.to === undefined ? migrations.length - 1 : migrations.findIndex(item => item.id === options.to);
  if (options.to !== undefined && last < 0) throw new Error(`Unknown migration ${options.to}`);
  const history = db.collection<{ _id: string; appliedAt: Date }>("migrations");
  const writing = options.action !== "status" && !options.dryRun;
  if (writing && options.confirmDb !== db.databaseName) throw new Error(`Writing requires --confirm-db ${db.databaseName}`);
  // Read history after taking the lock so sequential runners cannot use stale applied IDs.
  if (writing) await history.insertOne({ _id: "__lock", appliedAt: new Date() });
  try {
    const applied = await history.find({ _id: { $ne: "__lock" } }).toArray();
    const ids = new Set(applied.map(item => item._id));
    if (options.action === "status") {
      for (const migration of migrations) log(`${migration.id}: ${ids.has(migration.id) ? "applied" : "pending"}`);
      return;
    }
    const direction = options.action;
    const selected = direction === "up" ? migrations.slice(0, last + 1).filter(item => !ids.has(item.id))
      : migrations.filter(item => ids.has(item.id)).reverse().slice(0, 1);
    // Preflight all pending migrations before changing any data or indexes.
    for (const migration of selected) {
      const plan = await migration.plan(db, direction);
      log(`${migration.id} ${direction}: ${JSON.stringify(plan)}`);
      if (plan.blockingDuplicates) throw new Error("Board hash duplicates block migration; no changes made");
    }
    if (options.dryRun) return;
    for (const migration of selected) {
      if (direction === "up") {
        await migration.up(db);
        await history.insertOne({ _id: migration.id, appliedAt: new Date() });
      } else {
        await migration.down(db);
        await history.deleteOne({ _id: migration.id });
      }
      log(`${migration.id}: ${direction} complete`);
    }
  } finally {
    if (writing) await history.deleteOne({ _id: "__lock" });
  }
}
