import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import mongoose from "mongoose";
import { UserModel } from "../db.js";


export interface CustomRequest extends Request {
  userId?: string;
  /** The version of the user's credentials this session was signed in with. */
  tokenVersion?: number;
}

export async function AuthMiddleware(
  req: CustomRequest,
  res: Response,
  next: NextFunction,
) {
  const authorization = req.headers["authorization"];

  if (!authorization) {
    return res.status(401).json({ message: "No token provided" });
  }

  try {
    const token = authorization.replace(/^Bearer\s+/i, "").trim();
    const decodedData = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof decodedData === "string" || typeof decodedData.sub !== "string"
      || !mongoose.isObjectIdOrHexString(decodedData.sub)
      || typeof decodedData.tv !== "number" || !Number.isInteger(decodedData.tv)
      || decodedData.tv < 0 || typeof decodedData.exp !== "number") {
      return res.status(401).json({ message: "Invalid token" });
    }

    const user = await UserModel.findById(decodedData.sub).select("tokenVersion deletedAt").lean();
    if (!user || user.deletedAt || (user.tokenVersion ?? 0) !== decodedData.tv) {
      return res.status(401).json({ message: "Invalid token" });
    }

    req.userId = decodedData.sub;
    req.tokenVersion = decodedData.tv;
    next();
  } catch (error) {
    res.status(401).json({ message: "Invalid token" });
  }
}
