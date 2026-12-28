import express, { type Response } from "express";
import mongoose from "mongoose";
import { UserModel } from "../../db.js";
import { AuthMiddleware, type CustomRequest } from "../../middlewares/AuthMiddleware.js";
import { revisitLimiter } from "../../middlewares/rateLimits.js";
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
