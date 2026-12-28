import express, { type Response } from "express";
import mongoose from "mongoose";
import * as z from "zod";
import { askModel } from "../../config/askModel.js";
import { TextModelError } from "../../integrations/llm.js";
import { AuthMiddleware, type CustomRequest } from "../../middlewares/AuthMiddleware.js";
import { askLimiters } from "../../middlewares/rateLimits.js";
import type { AskResponse } from "../../shared/ask.js";
import { aiEnabledFor } from "../search/aiSetting.js";
import { searchContent } from "../search/service.js";
import { deleteConversation, listConversations, readConversation, readHistory, saveTurn, toCitedItem } from "./conversations.js";
import { HISTORY_TURNS } from "./prompts/rewrite.v1.js";
import { ASK_ITEMS, createAskService, QUESTION_MAX } from "./service.js";

export const askRouter = express.Router();
const sendError = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message }, message });
const ownerOf = (req: CustomRequest) => new mongoose.Types.ObjectId(req.userId);
// Someone else's conversation looks exactly like one that does not exist.
const conversationNotFound = (res: Response) => sendError(res, 404, "not_found", "Conversation not found.");

askRouter.param("conversationId", (_req, _res, next, value: string) => {
  next(mongoose.isObjectIdOrHexString(value) ? undefined : new mongoose.Error.CastError("ObjectId", value, "conversationId"));
});

const askSchema = z.object({
  question: z.string().trim().min(1).max(QUESTION_MAX),
  conversationId: z.string().refine(mongoose.isObjectIdOrHexString, "Invalid conversation ID.").optional(),
});
const ask = askModel && createAskService({
  model: askModel, search: async (userId, query) => (await searchContent(userId, query, {}, ASK_ITEMS)).results,
});

askRouter.post("/ask", AuthMiddleware, ...askLimiters, async (req: CustomRequest, res) => {
  const { question, conversationId } = askSchema.parse(req.body);
  const userId = ownerOf(req);
  if (!await aiEnabledFor(userId)) return sendError(res, 403, "ai_unavailable", "AI features are turned off for your account. You can turn them on in Settings.");
  if (!ask) return sendError(res, 503, "ai_unavailable", "AI features are unavailable.");
  const history = conversationId ? await readHistory(userId, conversationId, HISTORY_TURNS) : [];
  if (!history) return conversationNotFound(res);
  try {
    const { answer, citations, confidence, outcome, droppedRefs } = await ask({ userId, question, history, log: req.log });
    if (droppedRefs || outcome === "failed") req.log.warn({ outcome, droppedRefs }, "Ask reply needed correction");
    // Cancelled while waiting. The user never saw this answer, so it must not turn up in the conversation.
    if (res.closed) return;
    const id = await saveTurn(userId, conversationId, question, answer, citations.map(({ n, item, quote }) => ({ n, itemId: item._id, ...(quote ? { quote } : {}) })), confidence);
    return res.json({ answer, citations: citations.map(({ item, ...rest }) => ({ ...rest, item: toCitedItem(item) })), confidence, conversationId: id } satisfies AskResponse);
  } catch (error) {
    if (!(error instanceof TextModelError)) throw error;
    // The provider's own rate limit is not the user's quota, so it is reported as a busy service.
    if (error.reason === "timeout") return sendError(res, 504, "timeout", "The AI took too long, try again.");
    return sendError(res, 503, "provider_busy", "AI service is currently busy. Please try again in a moment.");
  }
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
