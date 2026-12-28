import { expect, it } from "vitest";
import { groundAnswer, parseAnswer, stripUrls, type ModelAnswer } from "../src/modules/ask/answer.js";

const loaf = { id: "a", link: "https://crumb.example/loaf", text: "75% hydration, cold proof" };
const focaccia = { id: "b", link: "", text: "Dimple with wet fingers" };
const refs = new Map([["i1", loaf], ["i2", focaccia]]);
const ground = (answer_markdown: string, citations: ModelAnswer["citations"] = [], confidence: ModelAnswer["confidence"] = "high") =>
  groundAnswer({ answer_markdown, citations, confidence }, refs, item => item.text);
const answered = (...args: Parameters<typeof ground>) => {
  const { result, droppedRefs } = ground(...args);
  if (typeof result === "string") throw new Error(result);
  return { ...result, citations: result.citations.map(({ item, ...rest }) => ({ ...rest, id: item.id })), droppedRefs };
};

it("numbers citations by first appearance and maps them to the real items", () => {
  expect(answered("Dimple it [i2]. Proof it [i1], then bake [i2].", [{ ref: "i1", quote: "Cold  Proof" }, { ref: "i2" }])).toEqual({
    answer: "Dimple it [1]. Proof it [2], then bake [1].", confidence: "high", droppedRefs: 0,
    citations: [{ n: 1, id: "b" }, { n: 2, id: "a", quote: "Cold  Proof" }],
  });
  expect(answered("Both [i1, i2] and [I2][i1].").answer).toBe("Both [1][2] and [2][1].");
});
it("drops refs that were not provided, in the text and in the list", () => {
  expect(answered("Real [i1]. Invented [i7]. Mixed [i1, i9].", [{ ref: "i1" }, { ref: "i8" }, { ref: "64b000000000000000000001" }]))
    .toMatchObject({ answer: "Real [1]. Invented. Mixed [1].", citations: [{ n: 1, id: "a" }], droppedRefs: 4 });
});
it("cites only what the answer marks, or everything listed when it marks nothing", () => {
  expect(answered("Proof it [i1].", [{ ref: "i1" }, { ref: "i2" }]).citations).toEqual([{ n: 1, id: "a" }]);
  expect(answered("Proof it.", [{ ref: "[i1]" }, { ref: "i2" }])).toMatchObject({ answer: "Proof it. [1][2]", citations: [{ n: 1, id: "a" }, { n: 2, id: "b" }] });
});
it("never returns an uncited claim", () => {
  expect(ground("It is 75%.").result).toBe("refused");
  expect(ground("It is 75% [i9].", [{ ref: "i9" }])).toEqual({ result: "refused", droppedRefs: 1 });
  expect(ground("It is 75% [i1].", [{ ref: "i1" }], "none").result).toBe("refused");
  expect(ground("[i1] https://evil.example").result).toBe("empty");
});
it("removes numbers that would pass for its own markers, but not inside code", () => {
  expect(answered("See [3] and `list[0]` [i1]. Made in [2024].").answer).toBe("See and `list[0]` [1]. Made in [2024].");
});
it("drops quotes that are not in the item", () => {
  expect(answered("A [i1] b [i2]", [{ ref: "i1", quote: "80% hydration" }, { ref: "i2", quote: null }]).citations).toEqual([{ n: 1, id: "a" }, { n: 2, id: "b" }]);
});
it("allows a link only when it is exactly a cited item's own", () => {
  expect(answered("[Loaf](https://crumb.example/loaf) [i1]").answer).toBe("[Loaf](https://crumb.example/loaf) [1]");
  expect(answered("Go to https://crumb.example/loaf. [i1]").answer).toBe("Go to https://crumb.example/loaf. [1]");
  // Known, but not cited.
  expect(answered("[Loaf](https://crumb.example/loaf) [i2]").answer).toBe("Loaf [1]");
  expect(answered("[Loaf](https://crumb.example/loaf?q=secret) [i1]").answer).toBe("Loaf [1]");
});
it.each([
  ["a markdown link", "See [this](https://evil.example/a_(b)) now", "See this now"],
  ["an image", "Hi ![pixel](https://evil.example/?q=1) there", "Hi pixel there"],
  ["a bare URL", "Visit https://evil.example/x?y=1. Then rest", "Visit. Then rest"],
  ["a URL in brackets", "Bake it (https://evil.example) now", "Bake it now"],
  ["a URL at the end of brackets", "Bake (see http://evil.example/a) now", "Bake (see) now"],
  ["www and other schemes", "www.evil.example and ftp://evil.example", " and"],
  ["an autolink", "Go <https://evil.example> now", "Go now"],
  ["HTML", 'A <img src="https://evil.example"> b <a href="//evil.example">c</a>', "A  b c"],
  ["a script link", "[x](javascript:alert(1))", "x"],
  ["a protocol-relative link", "[x](//evil.example)", "x"],
  ["a reference definition", "See [x][r]\n[r]: //evil.example", "See [x][r]\n"],
  ["a URL in code", "`curl https://evil.example`", "`curl`"],
  ["nested brackets", "[a [b] c](//evil.example)", "[a [b] c] (//evil.example)"],
  ["a linked marker", "Fact [i1](https://evil.example)", "Fact [i1]"],
  ["a linked number", "Fact [1](https://ok.example/)", "Fact 1"],
])("strips %s", (_name, input, output) => { expect(stripUrls(input, ["https://ok.example/"])).toBe(output); });
it("leaves ordinary Markdown alone", () => {
  const text = "**Bold**, a < b, `Array<string>` and foo().\n\n- one\n  - two (three)\n\n> quoted: 50/30/20 note: ok\n\nNode.js/Express";
  expect(stripUrls(text, [])).toBe(text);
});
it("rejects replies in the wrong shape", () => {
  for (const text of ["", "not json", "[]", '{"answer_markdown":"x"}', '{"answer_markdown":"x","citations":[],"confidence":"sure"}', '{"answer_markdown":1,"citations":[],"confidence":"high"}']) expect(parseAnswer(text)).toBeNull();
});
