import mongoose from "mongoose";
import { z } from "zod";

const cursorSchema = z.object({ v: z.literal(1), at: z.iso.datetime(), id: z.string().regex(/^[a-f\d]{24}$/i), score: z.number().optional() });
/** The last item of a page. Only pages that are ranked, rather than by date, have a score. */
export interface Cursor { createdAt: Date; _id: mongoose.Types.ObjectId; score: number }
export const encodeCursor = ({ createdAt, _id, score }: Omit<Cursor, "score"> & { score?: number }) =>
  Buffer.from(JSON.stringify({ v: 1, at: createdAt.toISOString(), id: _id.toString(), score })).toString("base64url");
export function pagination(query: Record<string, unknown>) {
  const { limit, cursor } = z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(512).regex(/^[A-Za-z0-9_-]+$/).optional(),
  }).parse(query);
  let decoded: z.infer<typeof cursorSchema> | undefined;
  if (cursor) {
    let value: unknown;
    try { value = JSON.parse(Buffer.from(cursor, "base64url").toString()); } catch { value = null; }
    decoded = cursorSchema.parse(value);
  }
  const boundary = decoded ? { $or: [
    { createdAt: { $lt: new Date(decoded.at) } },
    { createdAt: new Date(decoded.at), _id: { $lt: new mongoose.Types.ObjectId(decoded.id) } },
  ] } : {};
  return { limit, boundary, ...(decoded ? { after: { createdAt: new Date(decoded.at), _id: new mongoose.Types.ObjectId(decoded.id), score: decoded.score } } : {}) };
}
export function page<T extends { _id: mongoose.Types.ObjectId; createdAt?: Date }>(items: T[], limit: number) {
  const contents = items.slice(0, limit);
  const last = contents.at(-1);
  const nextCursor = items.length > limit && last?.createdAt
    ? encodeCursor({ createdAt: last.createdAt, _id: last._id }) : null;
  return { contents, nextCursor };
}
