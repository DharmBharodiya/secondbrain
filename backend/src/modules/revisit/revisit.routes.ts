import express, { type Response } from "express";
import mongoose from "mongoose";
import { UserModel } from "../../db.js";
import { AuthMiddleware, type CustomRequest } from "../../middlewares/AuthMiddleware.js";
import { revisitLimiter } from "../../middlewares/rateLimits.js";
import { revisitActions, type RevisitActionResult } from "../../shared/revisit.js";
import { decide } from "./actions.js";
import { readRevisitToday } from "./service.js";
import { revisitSettingsSchema } from "./settings.js";

export const revisitRouter = express.Router();
const ownerOf = (req: CustomRequest) => new mongoose.Types.ObjectId(req.userId);

revisitRouter.put("/user/revisit", AuthMiddleware, revisitLimiter, async (req: CustomRequest, res) => {
  const settings = revisitSettingsSchema.parse(req.body);
  await UserModel.updateOne({ _id: ownerOf(req) }, { $set: settings });
  res.json({ message: "Revisit settings saved." });
});
revisitRouter.get("/revisit/today", AuthMiddleware, revisitLimiter, async (req: CustomRequest, res) => {
  const today = await readRevisitToday(ownerOf(req));
  if (!today) return res.status(401).json({ message: "User no longer exists." });
  return res.json(today);
});

const messages = { done: "Marked as done. It won't come back in Revisit.", letgo: "Moved to Archived." };
const notListed = (res: Response) => {
  const message = "This item is not in your Revisit list.";
  return res.status(404).json({ error: { code: "not_found", message }, message });
};
revisitRouter.param("contentId", (_req, _res, next, value: string) => {
  next(mongoose.isObjectIdOrHexString(value) ? undefined : new mongoose.Error.CastError("ObjectId", value, "contentId"));
});
revisitRouter.post("/revisit/:contentId/undo", AuthMiddleware, revisitLimiter, async (req: CustomRequest, res) => {
  if (!await decide(ownerOf(req), new mongoose.Types.ObjectId(req.params.contentId as string), null)) return notListed(res);
  return res.json({ message: "Back on today's list." } satisfies RevisitActionResult);
});
for (const action of revisitActions) revisitRouter.post(`/revisit/:contentId/${action}`, AuthMiddleware, revisitLimiter, async (req: CustomRequest, res) => {
  const decision = await decide(ownerOf(req), new mongoose.Types.ObjectId(req.params.contentId as string), action);
  if (!decision) return notListed(res);
  return res.json({
    message: action === "later" ? `Coming back in ${decision.snoozedDays} days.` : messages[action],
    // Letting go does not change what others can see, so the app offers to do that as well.
    ...(decision.onPublicBoard ? { onPublicBoard: true } : {}),
    ...(decision.publicTrailCount ? { publicTrailCount: decision.publicTrailCount } : {}),
  } satisfies RevisitActionResult);
});
