import express, { type Response } from "express";
import mongoose from "mongoose";
import { AuthMiddleware, type CustomRequest } from "../../middlewares/AuthMiddleware.js";
import { deleteConversation, listConversations, readConversation } from "./conversations.js";

export const askRouter = express.Router();
const sendError = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message }, message });
const ownerOf = (req: CustomRequest) => new mongoose.Types.ObjectId(req.userId);
// Someone else's conversation looks exactly like one that does not exist.
const conversationNotFound = (res: Response) => sendError(res, 404, "not_found", "Conversation not found.");

askRouter.param("conversationId", (_req, _res, next, value: string) => {
  next(mongoose.isObjectIdOrHexString(value) ? undefined : new mongoose.Error.CastError("ObjectId", value, "conversationId"));
});

askRouter.get("/ask/conversations", AuthMiddleware, async (req: CustomRequest, res) => {
  res.json({ conversations: await listConversations(ownerOf(req)) });
});
askRouter.get("/ask/conversations/:conversationId", AuthMiddleware, async (req: CustomRequest, res) => {
  const conversation = await readConversation(ownerOf(req), req.params.conversationId as string);
  if (!conversation) return conversationNotFound(res);
  return res.json({ conversation });
});
askRouter.delete("/ask/conversations/:conversationId", AuthMiddleware, async (req: CustomRequest, res) => {
  if (!await deleteConversation(ownerOf(req), req.params.conversationId as string)) return conversationNotFound(res);
  return res.json({ message: "Conversation deleted." });
});
