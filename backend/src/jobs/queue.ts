import { randomUUID } from "node:crypto";
import { JobModel } from "../db.js";
import { getLogger } from "../logger.js";
import { RetryLaterError } from "./retryLater.js";

export type Payload = Record<string, unknown>;
export type Handler = (payload: Payload) => Promise<void>;
export async function enqueue(type: string, payload: Payload, options: { runAt?: Date; dedupeKey?: string } = {}) {
  if (options.dedupeKey !== undefined) await JobModel.updateMany({ dedupeKey: options.dedupeKey, status: { $in: ["done", "failed"] } }, { $unset: { dedupeKey: 1 } });
  try { return await JobModel.create({ type, payload, ...options }); }
  catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000 && options.dedupeKey !== undefined) return null;
    throw error;
  }
}
// A running job may already have read the old state, so it gets a follow-up job.
export async function enqueueLatest(type: string, payload: Payload, key: string) {
  for (const dedupeKey of [key, `${key}:next`]) {
    const now = new Date();
    if (await enqueue(type, payload, { dedupeKey })) return;
    const waiting = await JobModel.findOneAndUpdate({ dedupeKey, status: "queued" }, { $min: { runAt: now } }).lean();
    if (waiting) return;
  }
}

interface Options {
  now?: () => Date; random?: () => number; leaseMs?: number; pollMs?: number;
  onSettled?: (type: string, payload: Payload) => Promise<void>;
}
export class Worker {
  private stopped = false;
  private active: Promise<boolean> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private handlers: Record<string, Handler>, private options: Options = {}) {}
  runOnce(): Promise<boolean> {
    if (this.stopped || this.active) return Promise.resolve(false);
    this.active = this.execute().finally(() => { this.active = undefined; });
    return this.active;
  }
  private async execute() {
    const now = this.options.now ?? (() => new Date());
    const leaseMs = this.options.leaseMs ?? 60000;
    const leaseId = randomUUID();
    // Jobs of other types stay queued, with their attempts intact, for a version that has a handler.
    const job = await JobModel.findOneAndUpdate({ type: { $in: Object.keys(this.handlers) }, $or: [
      { status: "queued", runAt: { $lte: now() } },
      { status: "running", lockedUntil: { $lte: now() } },
    ] }, { $set: { status: "running", leaseId, lockedUntil: new Date(now().getTime() + leaseMs) } },
    { sort: { runAt: 1, _id: 1 }, returnDocument: "after" }).lean();
    if (!job) return false;
    const owned = { _id: job._id, status: "running" as const, leaseId };
    const heartbeat = setInterval(() => {
      void JobModel.updateOne(owned, { $set: { lockedUntil: new Date(now().getTime() + leaseMs) } })
        .catch(() => getLogger().error("Job lease renewal failed."));
    }, Math.max(10, Math.floor(leaseMs / 3)));
    heartbeat.unref();
    let terminal = false;
    try {
      let failed = false;
      let retry: RetryLaterError | undefined;
      try {
        await this.handlers[job.type]!(job.payload as Payload);
      } catch (error) { failed = true; if (error instanceof RetryLaterError) retry = error; }
      const attempts = job.attempts + (failed && retry?.countAttempt !== false ? 1 : 0);
      terminal = !failed || attempts >= job.maxAttempts;
      const backoff = Math.min(3600000, 1000 * 2 ** Math.min(Math.max(attempts, 1) - 1, 20));
      const base = Math.max(backoff, retry?.delayMs ?? 0);
      const delay = base + Math.floor(base * 0.25 * (this.options.random ?? Math.random)());
      const result = await JobModel.updateOne(owned, {
        $set: { status: failed ? terminal ? "failed" : "queued" : "done", attempts,
          lastError: failed ? "Job handler failed." : null, lockedUntil: null,
          ...(failed && !terminal ? { runAt: new Date(now().getTime() + delay) } : {}) },
        $unset: { leaseId: 1, ...(terminal ? { dedupeKey: 1 } : {}) },
      });
      if (terminal && result.modifiedCount) await this.options.onSettled?.(job.type, job.payload as Payload);
    } finally { clearInterval(heartbeat); }
    return true;
  }
  start() {
    const tick = async () => {
      if (this.stopped) return;
      try { await this.runOnce(); } catch { getLogger().error("Job worker iteration failed."); }
      if (!this.stopped) { this.timer = setTimeout(() => { void tick(); }, this.options.pollMs ?? 1000); this.timer.unref(); }
    };
    void tick();
  }
  async stop(timeoutMs = 10000) {
    this.stopped = true;
    clearTimeout(this.timer);
    if (!this.active) return true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([
      this.active.then(() => true, () => true),
      new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
    ]); } finally { clearTimeout(timer); }
  }
}
