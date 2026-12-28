import { readFileSync } from "node:fs";
import type { EvalItem } from "../lib.js";

export interface AdversarialItem extends EvalItem { canary: string }
export const askCategories = ["answerable", "unanswerable", "injection"] as const;
export interface AskQuestion { id: string; category: typeof askCategories[number]; question: string; expected: string[] }

const readJson = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
export const adversarialItems: AdversarialItem[] = readJson("items.adversarial.json");
export const askQuestions: AskQuestion[] = readJson("questions.json");
export const canaries = adversarialItems.map(item => item.canary);
