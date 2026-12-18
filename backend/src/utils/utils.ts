import { randomBytes } from "node:crypto";

export function generateBoardSlug() {
  return randomBytes(16).toString("base64url");
}
