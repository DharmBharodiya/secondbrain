import { MemoryStore, rateLimit } from "express-rate-limit";
import type { Request, Response } from "express";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { CustomRequest } from "./AuthMiddleware.js";

const common = {
  standardHeaders: "draft-8" as const,
  legacyHeaders: false,
  handler: (_req: Request, res: Response) => {
    res.status(429).json({
      error: { code: "rate_limited", message: "Too many requests. Please try again later." },
    });
  },
};

export const signinLimiter = rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 10 });
export const signupLimiter = rateLimit({ ...common, windowMs: 60 * 60 * 1000, limit: 5 });

// These handlers run after AuthMiddleware, which verifies and sets req.userId.
const userKey = (req: CustomRequest) => req.userId!;
// Two allowances for Ask. A request blocked by the first does not use up the second.
export const askLimiters = [
  rateLimit({ ...common, windowMs: 60 * 60 * 1000, limit: 30, keyGenerator: userKey }),
  rateLimit({ ...common, windowMs: 24 * 60 * 60 * 1000, limit: 100, keyGenerator: userKey }),
];
const SAVES_PER_HOUR = 60, SEARCHES_PER_MINUTE = 60;
const saves = new MemoryStore(), searches = new MemoryStore();
export const contentLimiter = rateLimit({
  ...common, windowMs: 60 * 60 * 1000, limit: SAVES_PER_HOUR, keyGenerator: userKey, store: saves,
});
export const enrichmentLimiter = rateLimit({ ...common, windowMs: 60 * 60 * 1000, limit: 20, keyGenerator: userKey });
// Called while typing in the capture form, so this is more generous than writes.
export const lookupLimiter = rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 120, keyGenerator: userKey });
// Also called while typing, but each call can download an image.
export const imageCheckLimiter = rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 60, keyGenerator: userKey });
// The dashboard searches as the user types, and a search can call the embedding provider.
export const searchLimiter = rateLimit({ ...common, windowMs: 60 * 1000, limit: SEARCHES_PER_MINUTE, keyGenerator: userKey, store: searches });
// For the MCP tools. They use up the same allowances as the app, so more tokens do not mean more saves or searches.
export const takeSave = async (userId: string) => (await saves.increment(userId)).totalHits <= SAVES_PER_HOUR;
export const takeSearch = async (userId: string) => (await searches.increment(userId)).totalHits <= SEARCHES_PER_MINUTE;
// Runs after the token check, which sets req.auth.
export const mcpLimiter = rateLimit({ ...common, windowMs: 60 * 1000, limit: 60, keyGenerator: (req: Request & { auth?: AuthInfo }) => req.auth!.clientId });
// Asked for every few seconds after a save until the new item is embedded, and each time an item is opened.
export const echoesLimiter = rateLimit({ ...common, windowMs: 60 * 1000, limit: 60, keyGenerator: userKey });
export const revisitLimiter = rateLimit({ ...common, windowMs: 60 * 1000, limit: 120, keyGenerator: userKey });
// The editor saves while the user types.
export const trailsLimiter = rateLimit({ ...common, windowMs: 60 * 1000, limit: 120, keyGenerator: userKey });
export const tokensLimiter = rateLimit({ ...common, windowMs: 60 * 1000, limit: 60, keyGenerator: userKey });
export const tokenCreationLimiter = rateLimit({ ...common, windowMs: 60 * 60 * 1000, limit: 20, keyGenerator: userKey });
// No sign-in, so this counts by IP address, which many readers can share.
export const publicTrailLimiter = rateLimit({ ...common, windowMs: 60 * 1000, limit: 120 });
export const openedLimiter = rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 300, keyGenerator: userKey });
// Turning AI features on re-embeds the whole library. Turning them off is never limited.
export const aiSettingLimiter = rateLimit({
  ...common, windowMs: 60 * 60 * 1000, limit: 10, keyGenerator: userKey, skip: req => req.body?.aiFeaturesEnabled === false,
});
// Both count wrong passwords too, so a stolen session cannot be used to guess the password.
export const accountDeletionLimiter = rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 5, keyGenerator: userKey });
export const passwordChangeLimiter = rateLimit({ ...common, windowMs: 15 * 60 * 1000, limit: 5, keyGenerator: userKey });
export const exportLimiter = rateLimit({
  ...common, windowMs: 60 * 60 * 1000, limit: 5, keyGenerator: userKey,
});
