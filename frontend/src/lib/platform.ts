export const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
export const paletteShortcut = () => isMac() ? { label: "⌘K", aria: "Meta+K" } : { label: "Ctrl K", aria: "Control+K" };
// Only the platform's own modifier, because Ctrl+K deletes to the end of the line in Mac text fields.
export function isPaletteShortcut(event: KeyboardEvent) {
  const modifier = isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  return modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k";
}
