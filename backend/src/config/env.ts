import * as z from "zod";
import type { SignOptions } from "jsonwebtoken";
import { DEFAULT_ASK_MODEL } from "./askDefaults.js";
import { DEFAULT_ECHO_MIN_SIMILARITY, DEFAULT_EMBEDDING_DIMS, DEFAULT_EMBEDDING_MODEL, DEFAULT_LEXICAL_TOP, DEFAULT_LEXICAL_WEIGHT, DEFAULT_MIN_SIMILARITY } from "./embeddingDefaults.js";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  WORKER_ENABLED: z.enum(["true", "false"]).default("true").transform(value => value === "true"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  TRUST_PROXY: z.enum(["false", "true", "1"]).default("false").transform((value) => value === "1" ? 1 : value === "true"),
  MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\/[^/]+\/.+/),
  JWT_SECRET: z.string().min(32),
  CLOUD_NAME: z.string().min(1),
  CLOUDINARY_FOLDER: z.string().trim().min(1).default("archive"),
  API_KEY: z.string().min(1),
  API_SECRET: z.string().min(1),
  // Optional: without it Ask is unavailable and search uses words only. A blank value counts as unset.
  GEMINI_API_KEY: z.string().trim().optional().transform(value => value || undefined),
  ASK_MODEL: z.string().trim().regex(/^[\w.-]+$/).default(DEFAULT_ASK_MODEL),
  EMBEDDING_MODEL: z.string().trim().regex(/^[\w.-]+$/).default(DEFAULT_EMBEDDING_MODEL),
  EMBEDDING_DIMS: z.coerce.number().int().min(128).max(3072).default(DEFAULT_EMBEDDING_DIMS),
  SEARCH_MIN_SIMILARITY: z.coerce.number().min(-1).max(1).default(DEFAULT_MIN_SIMILARITY),
  SEARCH_LEXICAL_WEIGHT: z.coerce.number().min(0).max(10).default(DEFAULT_LEXICAL_WEIGHT),
  SEARCH_LEXICAL_TOP: z.coerce.number().int().min(0).max(50).default(DEFAULT_LEXICAL_TOP),
  ECHO_MIN_SIMILARITY: z.coerce.number().min(-1).max(1).default(DEFAULT_ECHO_MIN_SIMILARITY),
  CORS_ORIGINS: z.string().transform((value) => value.split(",").map((origin) => origin.trim()))
    .pipe(z.array(z.url()).min(1)).transform((origins) => Object.freeze(origins)),
  PUBLIC_APP_URL: z.url(),
  BCRYPT_COST: z.coerce.number().int().min(4).max(31).default(12),
  JWT_TTL: z.string().regex(/^[1-9]\d*(?:s|m|h|d|w)$/).default("7d")
    .transform((value) => value as NonNullable<SignOptions["expiresIn"]>),
  INBOX_DAYS: z.coerce.number().int().min(1).max(365).default(14),
  UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
});

export function loadEnv(source: Record<string, string | undefined> = process.env) {
  const parsed = envSchema.safeParse({
    ...source,
    JWT_SECRET: source.JWT_SECRET ?? source.JWT_SECRET_USER,
  });
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))];
    // Never include input values or Zod's raw issues in a startup error.
    const rules = parsed.error.issues.map((issue) => {
      const schemaKey = String(issue.path[0]);
      const key = schemaKey === "JWT_SECRET" && source.JWT_SECRET === undefined
        ? "JWT_SECRET_USER" : schemaKey;
      const rule = source[key] === undefined ? "missing (required)"
        : issue.code === "too_small" ? "too short or below minimum"
        : issue.code === "too_big" ? "above maximum"
        : issue.code === "invalid_format" && "format" in issue && issue.format === "url" ? "invalid URL"
        : schemaKey === "JWT_SECRET" ? "must contain at least 32 characters"
        : schemaKey === "JWT_TTL" ? "expected a positive duration such as 7d"
        : schemaKey === "MONGODB_URI" ? "expected a mongodb:// or mongodb+srv:// URI with a database name"
        : "invalid type, format or allowed value";
      return `${key}: ${rule}`;
    });
    throw Object.assign(new Error(`Invalid environment variables: ${keys.join(", ")}`), {
      startupCategory: "config", rules,
    });
  }
  return Object.freeze(parsed.data);
}

export const env = loadEnv();
