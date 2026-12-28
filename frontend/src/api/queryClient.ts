import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "./client";

export const isRateLimited = (error: unknown) => error instanceof ApiError && error.status === 429;

export const rateLimitedMessage = "You're searching very fast. Wait a moment and try again.";

// Retrying a rate-limited request only spends more of the allowance. Other failures keep the default three retries.
export const createQueryClient = () => new QueryClient({
  defaultOptions: { queries: { retry: (failures, error) => !isRateLimited(error) && failures < 3 } },
});
