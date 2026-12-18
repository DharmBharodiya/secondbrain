import bcrypt from "bcrypt";
import type { Types } from "mongoose";
import type { Db, Migration } from "./runner.js";

interface Candidate { _id: Types.ObjectId; password: string; sharedQuote: string }

async function* matches(db: Db) {
  const users = db.collection<Candidate>("users").find({
    password: { $type: "string" }, sharedQuote: { $type: "string", $ne: "" },
  }, { projection: { _id: 1, password: 1, sharedQuote: 1 } });
  for await (const user of users) {
    // Check legacy whitespace too, without logging or persisting the submitted text.
    const candidates = new Set([user.sharedQuote, user.sharedQuote.trim()]);
    for (const phrase of candidates) {
      if (phrase && await bcrypt.compare(phrase, user.password).catch(() => false)) {
        yield user;
        break;
      }
    }
  }
}

export const taglineMigration: Migration = {
  id: "005-taglines",
  async plan(db, direction) {
    let clear = 0;
    if (direction === "up") for await (const _user of matches(db)) clear++;
    return { clear };
  },
  async up(db) {
    for await (const user of matches(db)) {
      await db.collection<Candidate>("users").updateOne({
        _id: user._id, password: user.password, sharedQuote: user.sharedQuote,
      }, { $set: { sharedQuote: "" } });
    }
  },
  async down() {
    // Security cleanup is intentionally irreversible: never restore an exposed password.
  },
};
