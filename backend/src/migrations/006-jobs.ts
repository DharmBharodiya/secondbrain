import { hasIndex, type Migration } from "./runner.js";
const names = ["jobs_due", "jobs_lease", "jobs_dedupe", "jobs_done_ttl"];
export const jobsMigration: Migration = {
  id: "006-jobs",
  async plan(db, direction): Promise<Record<string, number>> {
    const found = await Promise.all(names.map(name => hasIndex(db, "jobs", name)));
    return direction === "up" ? { indexesToCreate: found.filter(value => !value).length } : { indexesToDrop: found.filter(Boolean).length };
  },
  async up(db) {
    const jobs = db.collection("jobs");
    await jobs.createIndex({ status: 1, runAt: 1 }, { name: names[0]! });
    await jobs.createIndex({ lockedUntil: 1 }, { name: names[1]! });
    await jobs.createIndex({ dedupeKey: 1 }, { name: names[2]!, unique: true, sparse: true });
    await jobs.createIndex({ updatedAt: 1 }, { name: names[3]!, expireAfterSeconds: 604800, partialFilterExpression: { status: "done" } });
  },
  async down(db) { for (const name of names) if (await hasIndex(db, "jobs", name)) await db.collection("jobs").dropIndex(name); },
};
