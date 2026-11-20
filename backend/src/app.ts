import express from "express";
import type { ErrorRequestHandler } from "express";
import cors from "cors";
import mongoose from "mongoose";
import { ZodError } from "zod";
import multer from "multer";
import { env } from "./config/env.js";
import { router } from "./routes/routes.js";

export function buildApp() {
  const app = express();
  app.set("trust proxy", env.TRUST_PROXY);
  app.use(cors({ origin: [...env.CORS_ORIGINS] }));
  app.use(express.json({ limit: "100kb" }));
  app.use("/api/v1", router);
  app.use((_req, res) => {
    res.status(404).json({ error: { code: "not_found", message: "Route not found." } });
  });

  const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === "LIMIT_FILE_SIZE";
      res.status(tooLarge ? 413 : 400).json({ error: {
        code: tooLarge ? "file_too_large" : "invalid_upload", message: "Upload rejected.",
      }, message: "Upload rejected." });
    } else if (error instanceof ZodError) {
      res.status(400).json({ error: { code: "validation", fields: error.issues } });
    } else if (error instanceof mongoose.Error.CastError) {
      res.status(400).json({ error: { code: "validation", message: "Invalid identifier." } });
    } else if (typeof error === "object" && error !== null && "status" in error && error.status === 413) {
      res.status(413).json({ error: { code: "payload_too_large", message: "Request body is too large." } });
    } else if (error instanceof SyntaxError) {
      res.status(400).json({ error: { code: "validation", message: "Invalid JSON." } });
    } else {
      res.status(500).json({ error: { code: "internal", message: "Server error." } });
    }
  };
  app.use(errorHandler);
  return app;
}
