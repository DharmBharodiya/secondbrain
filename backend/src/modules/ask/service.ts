import type { Types } from "mongoose";
import type { Logger } from "pino";
import * as z from "zod";
import { TextModelError, type TextModel, type TextRequest } from "../../integrations/llm.js";
import type { AskConfidence } from "../../shared/ask.js";
import type { SearchResult } from "../../shared/contentSchema.js";
import { groundAnswer, parseAnswer, type GroundedCitation } from "./answer.js";
import { ANSWER_PROMPT_VERSION, answerSchema, buildAnswerPrompt, itemText } from "./prompts/answer.v1.js";
import { buildRewritePrompt, REWRITE_PROMPT_VERSION, rewriteSchema, type HistoryMessage } from "./prompts/rewrite.v1.js";

export const ASK_ITEMS = 10;
// The free tier is sometimes slow. A timeout or busy reply is tried once more, so a caller normally waits a minute at most.
export const ANSWER_TIMEOUT_MS = 30000;
export const QUESTION_MAX = 500;
export const NOT_FOUND_ANSWER = "I couldn't find this in your saved items.";
export const FAILED_ANSWER = "I couldn't produce an answer this time. Please try asking again.";

type Search = (userId: Types.ObjectId, query: string) => Promise<SearchResult[]>;
type Log = Pick<Logger, "info" | "warn">;
interface Dependencies { search: Search; model: TextModel }
interface AskInput { userId: Types.ObjectId; question: string; history?: HistoryMessage[]; log?: Log }
export interface AskResult {
  /** "failed" means the model gave no usable reply, which says nothing about what is saved. */
  outcome: "answered" | "refused" | "failed";
  answer: string; confidence: AskConfidence; citations: GroundedCitation<SearchResult>[];
  retrieved: SearchResult[]; droppedRefs: number;
}
const rewriteOutput = z.object({ question: z.string().trim().min(1) });

export function createAskService({ search, model }: Dependencies) {
  // A failed rewrite only makes retrieval less precise, so the question is then used as it was typed.
  async function resolveQuestion(question: string, history: HistoryMessage[], log: { log?: Log }) {
    if (!history.length) return question;
    try {
      const text = await model.generate({
        ...buildRewritePrompt(question, history), ...log, purpose: REWRITE_PROMPT_VERSION, schema: rewriteSchema,
        maxOutputTokens: 1024, timeoutMs: 5000, retries: 0,
      });
      return rewriteOutput.parse(JSON.parse(text)).question.slice(0, QUESTION_MAX);
    } catch (error) {
      if (error instanceof TextModelError || error instanceof SyntaxError || error instanceof z.ZodError) return question;
      throw error;
    }
  }

  return async function ask({ userId, question, history = [], log }: AskInput): Promise<AskResult> {
    const logging = log ? { log } : {};
    const resolved = await resolveQuestion(question, history, logging);
    const retrieved = (await search(userId, resolved)).slice(0, ASK_ITEMS);
    let droppedRefs = 0;
    const without = (outcome: "refused" | "failed", answer: string): AskResult => ({ outcome, answer, confidence: "none", citations: [], retrieved, droppedRefs });
    if (!retrieved.length) return without("refused", NOT_FOUND_ANSWER);

    const { system, prompt, refs } = buildAnswerPrompt(question, retrieved, resolved);
    const request: TextRequest = { system, prompt, ...logging, purpose: ANSWER_PROMPT_VERSION, schema: answerSchema, maxOutputTokens: 4096, timeoutMs: ANSWER_TIMEOUT_MS, retries: 1 };
    for (let attempt = 0; attempt < 2; attempt++) {
      let output;
      try { output = parseAnswer(await model.generate(request)); } catch (error) {
        // A blocked or empty reply counts as unparseable. Outages go to the caller, which can say so.
        if (!(error instanceof TextModelError) || error.reason !== "invalid_response") throw error;
      }
      if (!output) continue;
      const grounded = groundAnswer(output, refs, itemText, question);
      droppedRefs += grounded.droppedRefs;
      if (grounded.result === "refused") return without("refused", NOT_FOUND_ANSWER);
      if (grounded.result !== "empty") return { outcome: "answered", ...grounded.result, retrieved, droppedRefs };
    }
    return without("failed", FAILED_ANSWER);
  };
}
