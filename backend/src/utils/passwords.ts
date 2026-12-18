import bcrypt from "bcrypt";
import { env } from "../config/env.js";

export function hashPassword(password: string) {
  return bcrypt.hash(password, env.BCRYPT_COST);
}
