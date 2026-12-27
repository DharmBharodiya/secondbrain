import { GoogleGenerativeAI } from "@google/generative-ai";
import { env } from "./env.js";

// Undefined without an API key; callers must report that AI features are unavailable.
export const model = env.GEMINI_API_KEY
  ? new GoogleGenerativeAI(env.GEMINI_API_KEY).getGenerativeModel({ model: "gemini-3.1-flash-lite-preview" })
  : undefined;
