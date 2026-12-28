import express from "express";
import mongoose from "mongoose";
import { UserModel } from "../../db.js";
import { AuthMiddleware, type CustomRequest } from "../../middlewares/AuthMiddleware.js";
import { revisitLimiter } from "../../middlewares/rateLimits.js";
import { revisitSettingsSchema } from "./settings.js";

export const revisitRouter = express.Router();
const ownerOf = (req: CustomRequest) => new mongoose.Types.ObjectId(req.userId);

revisitRouter.put("/user/revisit", AuthMiddleware, revisitLimiter, async (req: CustomRequest, res) => {
  const settings = revisitSettingsSchema.parse(req.body);
  await UserModel.updateOne({ _id: ownerOf(req) }, { $set: settings });
  res.json({ message: "Revisit settings saved." });
});
