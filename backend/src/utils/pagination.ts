import mongoose from "mongoose";
import { z } from "zod";

const cursorSchema = z.object({ v: z.literal(1), at: z.iso.datetime(), id: z.string().regex(/^[a-f\d]{24}$/i) });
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
  return { limit, boundary };
}
export function page<T extends { _id: mongoose.Types.ObjectId; createdAt?: Date }>(items: T[], limit: number) {
  const contents = items.slice(0, limit);
  const last = contents.at(-1);
  const nextCursor = items.length > limit && last?.createdAt
    ? Buffer.from(JSON.stringify({ v: 1, at: last.createdAt.toISOString(), id: last._id.toString() })).toString("base64url") : null;
  return { contents, nextCursor };
}
