import type { mongo, Types } from "mongoose";

interface LogEntry { userId: Types.ObjectId; deletedAt: Date }

// Closes logged accounts that a restored backup has brought back. Works on the raw database, like the migrations,
// so it needs no other settings. The API's sweep then queues the usual delete-account job for each closed account.
export async function reapplyDeletions(db: mongo.Db, { write, log }: { write: boolean; log: (line: string) => void }) {
  const deletions = db.collection<LogEntry>("account_deletions"), users = db.collection("users");
  // An import that lost the ID types would match nobody and look like a clean result.
  if (await deletions.countDocuments({ $or: [{ userId: { $not: { $type: "objectId" } } }, { deletedAt: { $not: { $type: "date" } } }] })) {
    log("account_deletions has entries whose userId or deletedAt has the wrong type. Import the JSON file made by mongoexport.");
    throw new Error("Invalid account_deletions entries");
  }
  const entries = await deletions.countDocuments();
  let found = 0, open = 0, closed = 0;
  for await (const { userId } of deletions.find().sort({ _id: 1 })) {
    const user = await users.findOne({ _id: userId }, { projection: { deletedAt: 1 } });
    if (!user) continue;
    found++;
    if (user.deletedAt) continue; // Already closed; the sweep finishes it.
    open++;
    log(`${write ? "Closing" : "Would close"} account ${userId.toString()}`);
    // The same mark as DELETE /user: it ends sessions and hides the board at once.
    if (write) closed += (await users.updateOne({ _id: userId, deletedAt: null }, { $set: { deletedAt: new Date() }, $inc: { tokenVersion: 1 } })).modifiedCount;
  }
  const result = { entries, found, open, closed };
  log(JSON.stringify(result));
  return result;
}
