import { hasIndex, type Migration } from "./runner.js";

const name = "echo_dismissals_pair";

// Adds only what the previous version ignores, so it can run while that version is serving traffic.
export const echoDismissalsMigration: Migration = {
  id: "014-echo-dismissals",
  async plan(db, direction): Promise<Record<string, number>> {
    const exists = await hasIndex(db, "echo_dismissals", name);
    return direction === "down" ? { indexesToDrop: exists ? 1 : 0 } : { indexesToCreate: exists ? 0 : 1 };
  },
  async up(db) { await db.collection("echo_dismissals").createIndex({ userId: 1, a: 1, b: 1 }, { name, unique: true }); },
  async down(db) { if (await hasIndex(db, "echo_dismissals", name)) await db.collection("echo_dismissals").dropIndex(name); },
};
