// Removes control characters and invisible "tag" characters, which can hide instructions from the user.
export const visibleOnly = (text: string) => text.replace(/[\p{Cc}\u{E0000}-\u{E007F}]/gu, char => char === "\n" ? char : char === "\t" ? " " : "");
// Text that users or web pages wrote must not be able to close the block it is placed in, so it never contains < or >.
export const untrusted = (text: string) => visibleOnly(text).replaceAll("<", "‹").replaceAll(">", "›").trim();
// Cuts by code point, so it never leaves half a character.
export function clip(text: string, max: number) {
  const characters = [...text];
  return characters.length <= max ? text : characters.slice(0, Math.max(0, max - 1)).join("").trimEnd() + "…";
}
export const oneLine = (text: string) => untrusted(text).replace(/\s+/g, " ");
