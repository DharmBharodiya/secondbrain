import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, type AuthInfo } from "@modelcontextprotocol/server";
import express, { type NextFunction, type Request, type Response } from "express";
import { Types } from "mongoose";
import { env } from "../../config/env.js";
import { getLogger, requestError, safeText } from "../../logger.js";
import { mcpLimiter } from "../../middlewares/rateLimits.js";
import { verifyToken } from "../tokens/service.js";
import { buildMcpServer } from "./server.js";

export const mcpRouter = express.Router();
const BODY_MAX_BYTES = 100 * 1024;
type McpRequest = Request & { auth?: AuthInfo };
const sendError = (res: Response, status: number, code: string, message: string) => res.status(status).json({ error: { code, message }, message });

// The protocol requires this check. Apps that are not browsers send no Origin.
function checkOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.get("origin");
  if (origin === undefined || env.CORS_ORIGINS.includes(origin)) return next();
  return sendError(res, 403, "origin_not_allowed", "Requests from this website are not allowed.");
}
// Only personal access tokens work here, never the session of the web app.
async function requireToken(req: McpRequest, res: Response, next: NextFunction) {
  const token = /^Bearer +(\S+)$/i.exec(req.get("authorization") ?? "")?.[1];
  const owner = token ? await verifyToken(token) : null;
  if (!owner) {
    res.set("WWW-Authenticate", `Bearer realm="Archive"${token ? ', error="invalid_token"' : ""}`);
    return sendError(res, 401, "invalid_token", "A valid Archive access token is required. Create one in Archive under Settings, Connected apps.");
  }
  // The token itself goes no further than this.
  req.auth = { token: "", clientId: owner.tokenId.toString(), scopes: owner.scopes, extra: { userId: owner.userId.toString() } };
  return next();
}
// A batch would be many calls for the price of one request. The protocol dropped batches in 2025.
function rejectBatches(req: Request, res: Response, next: NextFunction) {
  if (!Array.isArray(req.body)) return next();
  return res.status(400).json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Batches are not supported. Send one message per request." } });
}

const reportError = (error: Error) => { getLogger().warn({ err: requestError(error) }, "MCP request rejected"); };
// Stateless: every request gets its own server, and nothing is kept between requests.
const handler = createMcpHandler(({ authInfo }) => buildMcpServer({ userId: new Types.ObjectId(authInfo!.extra!.userId as string), scopes: authInfo!.scopes }), {
  // Archive never notifies clients, so there is nothing to keep a stream open for.
  responseMode: "json", maxSubscriptions: 0, maxRequestBodySize: BODY_MAX_BYTES, onerror: reportError,
  logger: { warn: message => { getLogger().warn(safeText(String(message))); } },
});
const serve = toNodeHandler(handler, { maxRequestBodySize: BODY_MAX_BYTES, onerror: reportError });

mcpRouter.all("/mcp", checkOrigin, requireToken, mcpLimiter, express.json({ limit: BODY_MAX_BYTES }), rejectBatches, async (req: McpRequest, res) => {
  res.set("Cache-Control", "no-store");
  await serve(req, res, req.body);
});
