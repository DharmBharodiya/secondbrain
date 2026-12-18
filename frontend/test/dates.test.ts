import { expect, it } from "vitest";
import { formatContentDate } from "../src/lib/dates";
const now = new Date(2026, 11, 6, 15);
it.each([
  [new Date(2026, 11, 6, 1), "Today"],
  [new Date(2026, 11, 5, 23, 59), "Yesterday"],
  [new Date(2026, 11, 4), "2 days ago"],
  [new Date(2026, 10, 6), "30 days ago"],
  [new Date(2026, 10, 5), "Nov 5, 2026"],
  [new Date(2026, 11, 7), "Dec 7, 2026"],
  [new Date(2026, 11, 6, 16), "Dec 6, 2026"],
  ["invalid", "Unknown date"], ["", "Unknown date"],
] as const)("formats %s as %s", (date, expected) => {
  expect(formatContentDate(date instanceof Date ? date.toISOString() : date, now)).toBe(expected);
});
it("uses calendar days across daylight saving transitions", () => {
  expect(formatContentDate(new Date(2026, 2, 8, 1).toISOString(), new Date(2026, 2, 9, 0, 30))).toBe("Yesterday");
});
