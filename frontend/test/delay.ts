import { act } from "@testing-library/react";
import { vi } from "vitest";

/**
 * Makes a change and lets the delay it starts, such as a debounce, pass on a fake clock. Waiting in real time would use up part
 * of the second that findBy and waitFor allow, which is not enough on a busy computer.
 */
export async function afterDelay(ms: number, change: () => void) {
  vi.useFakeTimers();
  // The short second step runs what the request and its answer schedule.
  try { await act(async () => { change(); }); for (const step of [ms, 50]) await act(async () => { await vi.advanceTimersByTimeAsync(step); }); }
  finally { vi.useRealTimers(); }
}
