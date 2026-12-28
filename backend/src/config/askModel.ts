import { env } from "./env.js";
import { createTextModel } from "../integrations/llm.js";

// Undefined without an API key; callers must report that AI features are unavailable.
export const askModel = env.GEMINI_API_KEY ? createTextModel({ apiKey: env.GEMINI_API_KEY, model: env.ASK_MODEL }) : undefined;
