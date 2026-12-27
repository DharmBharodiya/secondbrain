// Thrown by a handler to choose its own retry delay. Deferrals made before any work was
// attempted should not use up one of the job's limited attempts.
export class RetryLaterError extends Error {
  constructor(public readonly delayMs: number, public readonly countAttempt: boolean) {
    super("Job should be retried later."); this.name = "RetryLaterError";
  }
}
