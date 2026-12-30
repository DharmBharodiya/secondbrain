import express from "express";
import type { ErrorRequestHandler, Response } from "express";
import cors from "cors";
import mongoose from "mongoose";
import { ZodError } from "zod";
import multer from "multer";
import { env } from "./config/env.js";
import { router } from "./routes/routes.js";
import { askRouter } from "./modules/ask/ask.routes.js";
import { revisitRouter } from "./modules/revisit/revisit.routes.js";
import { trailsRouter } from "./modules/trails/trails.routes.js";
import { tokensRouter } from "./modules/tokens/tokens.routes.js";
import { mcpRouter } from "./modules/mcp/mcp.routes.js";
import { getLogger, requestError } from "./logger.js";
import { requestLogging } from "./middlewares/requestLogging.js";
import type { Logger } from "pino";

function sendError(res: Response, status: number, code: string, message: string, fields?: unknown) {
  return res.status(status).json({ error: { code, message, ...(fields === undefined ? {} : { fields }) }, message });
}

export function buildApp(options: { logger?: Logger } = {}) {
  const app = express();
  app.use(requestLogging(options.logger ?? getLogger()));
  app.set("trust proxy", env.TRUST_PROXY);
  // Before CORS and the body parser: it is not for browsers, and reads a body only after checking the token.
  app.use("/api/v1", mcpRouter);
  app.use(cors({ origin: [...env.CORS_ORIGINS], exposedHeaders: ["x-request-id"] }));
  // The notes of a full trail do not fit in the usual limit, least of all in scripts that need three bytes per letter.
  app.use("/api/v1/trails", express.json({ limit: "320kb" }));
  app.use(express.json({ limit: "100kb" }));
  app.get("/healthz", (_req, res) => { res.json({ status: "ok" }); });
  app.get("/readyz", (_req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "not_ready" });
  });
  app.use("/api/v1", router, askRouter, revisitRouter, trailsRouter, tokensRouter);
  app.use((_req, res) => {
    sendError(res, 404, "not_found", "Route not found.");
  });

  const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
    req.log.error({ err: requestError(error), route: req.route?.path ?? "[unmatched]" }, "Request failed");
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      sendError(res, tooLarge ? 413 : 400, tooLarge ? "file_too_large" : "invalid_upload", "Upload rejected.");
    } else if (error instanceof ZodError) {
      sendError(res, 400, "validation", "Invalid request.", error.issues);
    } else if (error instanceof mongoose.Error.CastError) {
      sendError(res, 400, "invalid_id", "Invalid identifier.");
    } else if (typeof error === "object" && error !== null && "status" in error && error.status === 413) {
      sendError(res, 413, "payload_too_large", "Request body is too large.");
    } else if (error instanceof SyntaxError) {
      sendError(res, 400, "validation", "Invalid JSON.");
    } else {
      sendError(res, 500, "internal", "Server error.");
    }
  };
  app.use(errorHandler);
  return app;
}
