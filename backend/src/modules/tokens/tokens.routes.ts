import express, { type Response } from "express";
import mongoose from "mongoose";
import * as z from "zod";
import { AuthMiddleware, type CustomRequest } from "../../middlewares/AuthMiddleware.js";
import { tokenCreationLimiter, tokensLimiter } from "../../middlewares/rateLimits.js";
import { TOKEN_DEFAULT_DAYS, TOKEN_NAME_MAX, TOKENS_MAX } from "../../shared/tokens.js";
import { createToken, listTokens, revokeToken } from "./service.js";

export const tokensRouter = express.Router();
const sendError = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message }, message });
const ownerOf = (req: CustomRequest) => new mongoose.Types.ObjectId(req.userId);

tokensRouter.param("tokenId", (_req, _res, next, value: string) => {
  next(mongoose.isObjectIdOrHexString(value) ? undefined : new mongoose.Error.CastError("ObjectId", value, "tokenId"));
});

const createSchema = z.strictObject({
  name: z.string().trim().min(1).max(TOKEN_NAME_MAX),
  scopes: z.union([z.tuple([z.literal("read")]), z.tuple([z.literal("read"), z.literal("write")])], 'Scopes must be ["read"] or ["read","write"].'),
  expiresAt: z.iso.datetime({ offset: true }).transform(value => new Date(value)).refine(date => date.getTime() > Date.now(), "The expiry date must be in the future.").nullable().optional(),
  neverExpires: z.boolean().default(false),
}).refine(({ expiresAt, neverExpires }) => neverExpires ? !expiresAt : expiresAt !== null, { path: ["expiresAt"], message: "Send either an expiry date or neverExpires: true." })
  .transform(({ name, scopes, expiresAt, neverExpires }) => ({
    name, scopes, expiresAt: neverExpires ? null : expiresAt ?? new Date(Date.now() + TOKEN_DEFAULT_DAYS * 86_400_000),
  }));

tokensRouter.get("/tokens", AuthMiddleware, tokensLimiter, async (req: CustomRequest, res) => {
  res.json({ tokens: await listTokens(ownerOf(req)) });
});
tokensRouter.post("/tokens", AuthMiddleware, tokenCreationLimiter, async (req: CustomRequest, res) => {
  const created = await createToken(ownerOf(req), req.tokenVersion!, createSchema.parse(req.body));
  if (!created) return sendError(res, 409, "too_many_tokens", `You can have at most ${TOKENS_MAX} active tokens. Revoke one you no longer use first.`);
  return res.status(201).set("Cache-Control", "no-store").json(created);
});
tokensRouter.delete("/tokens/:tokenId", AuthMiddleware, tokensLimiter, async (req: CustomRequest, res) => {
  // Someone else's token looks exactly like one that does not exist.
  if (!await revokeToken({ _id: new mongoose.Types.ObjectId(req.params.tokenId as string), userId: ownerOf(req) })) return sendError(res, 404, "not_found", "Token not found.");
  return res.json({ message: "Token revoked." });
});
