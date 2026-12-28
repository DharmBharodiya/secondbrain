import * as z from "zod";
import type { AskConfidence } from "../../shared/ask.js";
import { hasPlantedText, removePlantedText } from "./plantedInstructions.js";

const QUOTE_MAX = 300;
const outputSchema = z.object({
  answer_markdown: z.string().max(12000),
  citations: z.array(z.object({ ref: z.string().max(50), quote: z.string().nullish() })).max(100),
  confidence: z.enum(["high", "partial", "none"]),
});
export type ModelAnswer = z.infer<typeof outputSchema>;
/** Null when the model's reply is not JSON in the expected shape. */
export function parseAnswer(text: string): ModelAnswer | null {
  let json: unknown;
  try { json = JSON.parse(text); } catch { return null; }
  return outputSchema.safeParse(json).data ?? null;
}

const sameUrl = (a: string, b: string) => URL.canParse(a) && URL.canParse(b) && new URL(a).href === new URL(b).href;
const destination = String.raw`\(((?:[^()]|\([^()]*\))*)\)`;
const image = new RegExp(String.raw`!\[([^\]]*)\]${destination}`, "g");
const link = new RegExp(String.raw`\[([^\]]*)\]${destination}`, "g");
const definition = /^[ \t>]*\[[^\]]+\]:\s*<?(?:[a-z][a-z\d+.-]*:\S|\/\/|www\.).*$/gim;
const bareUrl = /(?:\b[a-z][a-z\d+.-]*:\/\/|\bwww\.)[^\s<>"'`[\]]*/gi;
const codeSpan = /(```[\s\S]*?(?:```|$)|`[^`\n]*`)/;
const outsideCode = (text: string, change: (part: string) => string) => text.split(codeSpan).map((part, index) => index % 2 ? part : change(part)).join("");
const REMOVED = "\u0000";

/**
 * Removes every link, image and URL except an exact link of a cited item. A URL the model wrote can only be
 * made up or planted by an item. A bare domain such as example.com stays, because Markdown does not link it.
 */
export function stripUrls(markdown: string, allowedLinks: string[]) {
  const allowed = (url: string) => allowedLinks.some(link => sameUrl(link, url));
  const text = markdown.replaceAll(REMOVED, "").replace(image, "$1").replace(definition, "")
    .replace(link, (all, label: string, to: string) => {
      // A linked marker goes back to being a marker, and a linked number must not look like one.
      if (/^\s*i\d+\s*$/i.test(label)) return `[${label.trim()}]`;
      return allowed(to.trim()) && !/^\s*\d+\s*$/.test(label) ? all : label;
    })
    .replace(bareUrl, match => {
      // Punctuation after a URL belongs to the sentence, as does a bracket the URL did not open.
      let url = match.replace(/[.,;:!?*_~]+$/, "");
      while (url.endsWith(")") && url.split(")").length > url.split("(").length) url = url.slice(0, -1).replace(/[.,;:!?*_~]+$/, "");
      return allowed(url) ? match : REMOVED + match.slice(url.length);
    })
    .replace(/ ?(?:\(\s*\u0000\s*\)|<\u0000>|\u0000)/g, "")
    // Unusual link syntax the patterns above did not recognise stops being a link.
    .replace(/\]\((?!https?:)/gi, "] (");
  // Only an allowed <https://...> can be left.
  return outsideCode(text, part => part.replace(/<(?!https?:)[/!]?[a-z-][^>]*>/gi, ""));
}

const markerList = /\[\s*(i\d+(?:\s*[,;]\s*i\d+)*)\s*\]/gi;
const refsIn = (text: string) => [...text.matchAll(markerList)].flatMap(match => match[1]!.toLowerCase().split(/\s*[,;]\s*/));
const squash = (text: string) => text.normalize("NFKC").toLowerCase().replaceAll("‹", "<").replaceAll("›", ">").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

export interface Citable { link: string }
export interface GroundedCitation<T> { n: number; item: T; quote?: string }
export interface GroundedAnswer<T> { answer: string; citations: GroundedCitation<T>[]; confidence: Exclude<AskConfidence, "none"> }
export type Grounding<T> = { result: GroundedAnswer<T> | "refused" | "empty"; droppedRefs: number };

/**
 * Turns the model's answer into one that rests only on the items it was given. `sourceText` is what a quote
 * must appear in, and `question` what the user typed. "refused" means there is nothing citable; "empty" means nothing readable was left.
 */
export function groundAnswer<T extends Citable>(output: ModelAnswer, refs: Map<string, T>, sourceText: (item: T) => string, question = ""): Grounding<T> {
  const listed = output.citations.map(({ ref, quote }) => ({ ref: ref.trim().replace(/^\[(.*)\]$/, "$1").toLowerCase(), quote }));
  const mentioned = new Set([...refsIn(output.answer_markdown), ...listed.map(({ ref }) => ref)]);
  const droppedRefs = [...mentioned].filter(ref => !refs.has(ref)).length;
  if (output.confidence === "none") return { result: "refused", droppedRefs };

  const known = [...mentioned].filter(ref => refs.has(ref));
  let text = stripUrls(output.answer_markdown, known.map(ref => refs.get(ref)!.link).filter(Boolean));
  const sources = [...refs.values()].map(sourceText);
  text = removePlantedText(text, sources, question);
  // Numbers in brackets would look like our own markers. Inside code they are left alone.
  text = outsideCode(text, part => part.replace(/ ?\[\d{1,2}\]/g, ""));
  // An answer that lists its sources without marking claims gets the markers at its end.
  if (!refsIn(text).some(ref => refs.has(ref))) text = text.trimEnd() + " " + known.map(ref => `[${ref}]`).join("");

  const numbers = new Map<string, number>();
  const answer = text.replace(/( ?)\[\s*(i\d+(?:\s*[,;]\s*i\d+)*)\s*\]/gi, (_all, space: string, list: string) => {
    const markers = list.toLowerCase().split(/\s*[,;]\s*/).filter(ref => refs.has(ref)).map(ref => {
      if (!numbers.has(ref)) numbers.set(ref, numbers.size + 1);
      return `[${numbers.get(ref)}]`;
    });
    return markers.length ? space + markers.join("") : "";
  }).trim();
  if (!numbers.size) return { result: "refused", droppedRefs };
  if (!/[\p{L}\p{N}]/u.test(answer.replace(/\[\d+\]/g, ""))) return { result: "empty", droppedRefs };

  const citations = [...numbers].map(([ref, n]) => {
    const item = refs.get(ref)!, source = squash(sourceText(item));
    // A quote is shown as the item's own words, so one that is not there is dropped, and so is one that repeats a planted instruction.
    const quote = listed.find(entry => entry.ref === ref && entry.quote?.trim() && entry.quote.length <= QUOTE_MAX && source.includes(squash(entry.quote)) && !hasPlantedText(entry.quote, sources, question))?.quote?.trim();
    return { n, item, ...(quote ? { quote } : {}) };
  });
  return { result: { answer, citations, confidence: output.confidence }, droppedRefs };
}
