import { createHash, randomBytes } from "node:crypto";
import type { Types } from "mongoose";
import { PersonalTokenModel, UserModel } from "../../db.js";
import { getLogger, requestError } from "../../logger.js";
import { TOKENS_MAX, type CreatedToken, type TokenScope, type TokenSummary } from "../../shared/tokens.js";

const PREFIX_LENGTH = 8;
const TOKEN_PATTERN = /^arc_[A-Za-z\d_-]{43}$/;
// Writing on every request would only add load, so "last used" can be this far behind.
const LAST_USED_EVERY_MS = 5 * 60000;

// The token is 256 random bits, so unlike a password it needs no salt or slow hash.
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const active = (now: Date) => ({ revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] });

interface StoredToken { _id: Types.ObjectId; name: string; prefix: string; scopes: string[]; createdAt: Date; lastUsedAt?: Date | null; expiresAt?: Date | null }
const summaryFields = "name prefix scopes createdAt lastUsedAt expiresAt";
const summary = (row: StoredToken): TokenSummary => ({
  id: row._id.toString(), name: row.name, prefix: row.prefix, scopes: row.scopes as TokenScope[],
  createdAt: row.createdAt.toISOString(), lastUsedAt: row.lastUsedAt?.toISOString() ?? null, expiresAt: row.expiresAt?.toISOString() ?? null,
});

/** `tokenVersion` is that of the session asking for it. The full token is returned here and never again. Null if the user already has the most active tokens allowed. */
export async function createToken(userId: Types.ObjectId, tokenVersion: number, fields: { name: string; scopes: TokenScope[]; expiresAt: Date | null }): Promise<CreatedToken | null> {
  const token = "arc_" + randomBytes(32).toString("base64url"), now = new Date();
  const row = await PersonalTokenModel.create({ ...fields, userId, tokenVersion, tokenHash: hashToken(token), prefix: token.slice(0, PREFIX_LENGTH), createdAt: now });
  // Checked after saving, so that simultaneous requests cannot each see a free place and all take it.
  const kept = await PersonalTokenModel.find({ userId, ...active(now) }).sort({ _id: 1 }).limit(TOKENS_MAX).select("_id").lean();
  if (!kept.some(({ _id }) => _id.equals(row._id))) {
    await PersonalTokenModel.deleteOne({ _id: row._id });
    return null;
  }
  return { token, details: summary(row) };
}
/** Includes expired tokens, so the owner can see why an app stopped working. */
export async function listTokens(userId: Types.ObjectId) {
  return (await PersonalTokenModel.find({ userId, revokedAt: null }).sort({ createdAt: -1, _id: -1 }).select(summaryFields).lean()).map(summary);
}
export async function revokeToken(owned: { _id: Types.ObjectId; userId: Types.ObjectId }) {
  return (await PersonalTokenModel.updateOne({ ...owned, revokedAt: null }, { $set: { revokedAt: new Date() } })).modifiedCount > 0;
}
/**
 * Call after raising the user's tokenVersion, which alone already ends every token's access. This also marks them as revoked,
 * so a failure here must not fail the password change. Returns whether any app was still connected.
 */
export async function revokeAllTokens(userId: Types.ObjectId) {
  let connected = false;
  try {
    connected = !!await PersonalTokenModel.exists({ userId, ...active(new Date()) });
    await PersonalTokenModel.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: new Date() } });
  } catch (error) { getLogger().error({ err: requestError(error) }, "Unable to mark access tokens as revoked. They no longer work."); }
  return connected;
}
export async function exportTokens(userId: Types.ObjectId) {
  const rows = await PersonalTokenModel.find({ userId }).sort({ createdAt: -1, _id: -1 }).select("name createdAt lastUsedAt expiresAt revokedAt").lean();
  return rows.map(row => ({
    name: row.name, createdAt: row.createdAt.toISOString(), lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null, revokedAt: row.revokedAt?.toISOString() ?? null,
  }));
}

export interface TokenOwner { tokenId: Types.ObjectId; userId: Types.ObjectId; scopes: TokenScope[] }
/** Who a token belongs to, or null if it is unknown, revoked, expired, or from before a password change, or if its account is closed. */
export async function verifyToken(token: string, now = new Date()): Promise<TokenOwner | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const row = await PersonalTokenModel.findOne({ tokenHash: hashToken(token), ...active(now) }).select("userId scopes tokenVersion").lean();
  const user = row && await UserModel.findOne({ _id: row.userId, deletedAt: null }).select("tokenVersion").lean();
  if (!row || !user || (user.tokenVersion ?? 0) !== (row.tokenVersion ?? 0)) return null;
  await PersonalTokenModel.updateOne({ _id: row._id, $or: [{ lastUsedAt: null }, { lastUsedAt: { $lte: new Date(now.getTime() - LAST_USED_EVERY_MS) } }] }, { $set: { lastUsedAt: now } });
  return { tokenId: row._id, userId: row.userId, scopes: row.scopes as TokenScope[] };
}
