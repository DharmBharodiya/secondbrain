import { GoogleGenerativeAI } from "@google/generative-ai";
import { DEFAULT_ASK_MODEL } from "./askDefaults.js";
import { env } from "./env.js";

// Undefined without an API key; callers must report that AI features are unavailable.
export const model = env.GEMINI_API_KEY
  ? new GoogleGenerativeAI(env.GEMINI_API_KEY).getGenerativeModel({ model: DEFAULT_ASK_MODEL })
  : undefined;
