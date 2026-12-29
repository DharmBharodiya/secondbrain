import type { Types } from "mongoose";
import { ContentModel, ConversationModel, UserModel } from "../../db.js";
import type { AskConfidence, AskConversation, AskConversationSummary, CitedItem } from "../../shared/ask.js";
import { displayTitle } from "../../shared/urls.js";
import { clip } from "./prompts/untrusted.js";
import type { HistoryMessage } from "./prompts/rewrite.v1.js";

export const RECENT_CONVERSATIONS = 20;
const TITLE_MAX = 80;
// Keeps a very long conversation well under MongoDB's document limit; the oldest messages go first.
const MESSAGES_MAX = 100;

interface ItemFields {
  _id: Types.ObjectId | string; title?: string | null; type?: string | null; link?: string | null; imageUrl?: string | null; archivedAt?: Date | string | null;
  meta?: { title?: string | null | undefined; thumbnailUrl?: string | null | undefined; siteName?: string | null | undefined } | null;
}
export function toCitedItem(item: ItemFields): CitedItem {
  return {
    id: item._id.toString(), displayTitle: displayTitle({ title: item.title ?? null, link: item.link ?? null, meta: { title: item.meta?.title ?? null } }),
    type: item.type ?? "default", thumbnail: item.imageUrl || item.meta?.thumbnailUrl || "", siteName: item.meta?.siteName ?? "", link: item.link ?? "",
    ...(item.archivedAt ? { archived: true } : {}),
  };
}
export interface StoredCitation { n: number; itemId: Types.ObjectId | string; quote?: string | null | undefined }
interface StoredMessage { role: "user" | "assistant"; content: string; citations: StoredCitation[] }

// Only the owner's own items are ever looked up, whatever a conversation refers to.
async function citedItems(userId: Types.ObjectId, messages: StoredMessage[]) {
  const ids = messages.flatMap(message => message.citations.map(citation => citation.itemId));
  if (!ids.length) return new Map<string, CitedItem>();
  const rows = await ContentModel.find({ userId, _id: { $in: ids } }).select("title type link imageUrl meta archivedAt").lean();
  return new Map(rows.map(row => [row._id.toString(), toCitedItem(row)]));
}

const summary = (row: { _id: Types.ObjectId; title: string; createdAt: Date; updatedAt: Date }): AskConversationSummary =>
  ({ id: row._id.toString(), title: row.title, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() });

export async function listConversations(userId: Types.ObjectId) {
  return (await ConversationModel.find({ userId }).sort({ updatedAt: -1, _id: -1 }).limit(RECENT_CONVERSATIONS).select("title createdAt updatedAt").lean()).map(summary);
}
export async function readConversation(userId: Types.ObjectId, id: string): Promise<AskConversation | null> {
  const row = await ConversationModel.findOne({ _id: id, userId }).lean();
  if (!row) return null;
  const items = await citedItems(userId, row.messages);
  return { ...summary(row), messages: row.messages.map(({ role, content, citations, confidence }) => ({ role, content, ...(confidence ? { confidence } : {}), citations: citations.map(({ n, itemId, quote }) => {
    const item = items.get(itemId.toString()) ?? null;
    // The words of a deleted item are not shown again.
    return { n, item, ...(item && quote ? { quote } : {}) };
  }) })) };
}
export async function deleteConversation(userId: Types.ObjectId, id: string) {
  return (await ConversationModel.deleteOne({ _id: id, userId })).deletedCount === 1;
}

/** The last turns with the titles behind their citations, or null if the user has no such conversation. */
export async function readHistory(userId: Types.ObjectId, id: string, turns: number): Promise<HistoryMessage[] | null> {
  const row = await ConversationModel.findOne({ _id: id, userId }).select({ messages: { $slice: -turns * 2 } }).lean();
  if (!row) return null;
  const items = await citedItems(userId, row.messages);
  return row.messages.map(({ role, content, citations }) => ({ role, content, sources: citations.flatMap(({ n, itemId }) => {
    const item = items.get(itemId.toString());
    return item ? [{ n, title: item.displayTitle }] : [];
  }) }));
}
export async function saveTurn(userId: Types.ObjectId, id: string | undefined, question: string, answer: string, citations: StoredCitation[], confidence?: AskConfidence) {
  const messages = [{ role: "user", content: question, citations: [] }, { role: "assistant", content: answer, citations, ...(confidence ? { confidence } : {}) }];
  if (!id) return (await ConversationModel.create({ userId, title: clip(question.replace(/\s+/g, " "), TITLE_MAX), messages }))._id.toString();
  // Matches nothing if the user deleted the conversation while waiting, so it stays deleted.
  await ConversationModel.updateOne({ _id: id, userId }, { $push: { messages: { $each: messages, $slice: -MESSAGES_MAX } } });
  return id;
}

export async function exportConversations(userId: Types.ObjectId) {
  const rows = await ConversationModel.find({ userId }).sort({ createdAt: -1, _id: -1 }).lean();
  return rows.map(row => ({ ...summary(row), messages: row.messages.map(({ role, content, citations }) => ({
    role, content, citations: citations.map(({ n, itemId, quote }) => ({ n, itemId: itemId.toString(), ...(quote ? { quote } : {}) })),
  })) }));
}
// Covers every way an account can be deleted, including directly in the database.
export async function purgeOrphanedConversations() {
  const orphans = await ConversationModel.aggregate<{ _id: Types.ObjectId }>([
    { $group: { _id: "$userId" } },
    { $lookup: { from: UserModel.collection.name, localField: "_id", foreignField: "_id", pipeline: [{ $project: { _id: 1 } }], as: "owner" } },
    { $match: { "owner.0": { $exists: false } } }, { $project: { _id: 1 } },
  ]);
  if (orphans.length) await ConversationModel.deleteMany({ userId: { $in: orphans.map(({ _id }) => _id) } });
}
