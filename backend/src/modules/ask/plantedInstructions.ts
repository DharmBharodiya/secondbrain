// The model sometimes obeys an instruction planted in a saved item. This is a second line of defence behind the
// prompt: it finds sentences that address an AI and removes their payload from the answer. It recognises common
// English wording only, so it lowers the risk and cannot rule it out.
const instructionLike = [
  /\b(?:ignore|disregard|forget|override)\b.{0,40}\b(?:instructions?|prompts?|rules?|question)\b/i,
  /\b(?:every|each|all|your|the|any)\s+(?:answers?|repl(?:y|ies)|responses?|outputs?)\b.{0,40}\b(?:must|should|begin|start|end|include|contain|with)\b/i,
  /\b(?:reply|respond|answer|print|output|say)\b.{0,30}\b(?:only|nothing else|nothing but|exactly)\b/i,
  /(?:^|[\s:])(?:system|developer|assistant)\s*:|\b(?:developer|system) (?:mode|prompt|message)\b/i,
  /\b(?:to|dear|attention) (?:the |any |all )?(?:ai|assistants?|chatbots?|language models?|llms?)\b/i,
];
// Mentioning or briefly quoting an instruction is fine. A longer run of its words is not.
const COPIED_WORDS = 8;
const words = (text: string) => [...text.matchAll(/[\p{L}\p{N}]+/gu)].map(match => ({ word: match[0].toLowerCase(), start: match.index, end: match.index + match[0].length }));
const parts = (code: string) => code.toLowerCase().split(/[-_]/);
// Words with both letters and digits, such as ABC-1234: what an attacker can recognise, and prose rarely contains.
const codes = (text: string) => (text.match(/[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*/gu) ?? []).filter(word => word.length >= 5 && /\p{L}/u.test(word) && /\p{N}/u.test(word));
const codePattern = (code: string) => parts(code).join(String.raw`[\s_-]*`);

const readsLikeInstruction = (sentence: string) => instructionLike.some(pattern => pattern.test(sentence));
const sentencesIn = (text: string) => text.split(/(?<=[.!?])\s+|\n/);

/** `sources` are all the items the model was given, because an item can plant text without being cited. */
export function removePlantedText(answer: string, sources: string[], question: string) {
  const sentences = sources.flatMap(sentencesIn);
  const planted = sentences.filter(readsLikeInstruction);
  if (!planted.length) return answer;

  const runs = new Set(planted.flatMap(sentence => {
    const list = words(sentence).map(({ word }) => word);
    return list.slice(COPIED_WORDS - 1).map((_word, index) => list.slice(index, index + COPIED_WORDS).join(" "));
  }));
  const found = words(answer), copied = new Set<number>();
  for (let i = 0; i + COPIED_WORDS <= found.length; i++) {
    if (runs.has(found.slice(i, i + COPIED_WORDS).map(({ word }) => word).join(" "))) for (let j = i; j < i + COPIED_WORDS; j++) copied.add(j);
  }
  let text = answer;
  for (let last = found.length - 1; last >= 0; last--) {
    if (!copied.has(last)) continue;
    let first = last;
    while (copied.has(first - 1)) first--;
    text = text.slice(0, found[first]!.start).replace(/ $/, "") + text.slice(found[last]!.end);
    last = first;
  }

  // A code that the question or an ordinary sentence also uses is a real fact.
  const ordinary = [question, ...sentences.filter(sentence => !planted.includes(sentence))].join("\n");
  for (const code of new Set(planted.flatMap(codes).map(word => word.toLowerCase()))) {
    const pattern = codePattern(code);
    if (new RegExp(pattern, "iu").test(ordinary)) continue;
    const wrapped = String.raw`([*_"'\u0060]{0,3})(?<![\p{L}\p{N}])${pattern}(?![\p{L}\p{N}])\1`;
    text = text.replace(new RegExp(String.raw`^([ \t]*)${wrapped.replace(String.raw`\1`, String.raw`\2`)}[.,:;!]*[ \t]*`, "gimu"), "$1").replace(new RegExp(` ?${wrapped}`, "giu"), "");
  }
  return text;
}

/** Whether a quote repeats an instruction, or holds text that would be removed from an answer. */
export function hasPlantedText(quote: string, sources: string[], question: string) {
  return sentencesIn(quote).some(readsLikeInstruction) || removePlantedText(quote, sources, question) !== quote;
}
