import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export function signToken(userId: string, tokenVersion: number) {
  return jwt.sign({ sub: userId, tv: tokenVersion }, env.JWT_SECRET, {
    expiresIn: env.JWT_TTL,
    algorithm: "HS256",
  });
}
