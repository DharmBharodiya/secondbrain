import type { UserEvent } from "@testing-library/user-event";

// Fills a field with one input event. user.type() re-renders the page and waits on a timer
// for every character, so keep it for tests that are about typing itself.
export async function fill(user: UserEvent, field: Element, value: string) {
  await user.click(field);
  await user.paste(value);
}
