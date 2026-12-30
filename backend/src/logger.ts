import { pino, type Logger, type DestinationStream } from "pino";

export function safeText(text: string) {
  let safe = text.replace(/(:\/\/)[^\s]*@/g, "$1[REDACTED]@")
    .replace(/\beyJ[A-Za-z\d_-]+\.[A-Za-z\d_-]+\.[A-Za-z\d_-]+\b/g, "[REDACTED]")
    .replace(/arc_[A-Za-z\d_-]{43}/g, "[REDACTED]");
  for (const [key, value] of Object.entries(process.env)) {
    if (value && /SECRET|PASSWORD|TOKEN|API_KEY/i.test(key)) safe = safe.split(value).join("[REDACTED]");
  }
  return safe;
}

function redactFields(value: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof value === "string") return safeText(value);
  if (!value || typeof value !== "object") return value;
  if (Object.getPrototypeOf(value) !== Object.prototype && !Array.isArray(value)) return value;
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map(item => redactFields(item, seen));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key,
    /password|sharedQuote|token|authorization|cookie|secret|api_?key/i.test(key) ? "[REDACTED]" : redactFields(item, seen)]));
}

export function createLogger(options: { environment?: string; stream?: DestinationStream } = {}) {
  const environment = options.environment ?? process.env.NODE_ENV ?? "development";
  const config = {
    level: environment === "test" ? "silent" : "info",
    redact: { paths: ["password", "token", "*.password", "*.token", "req.headers.authorization", "req.headers.cookie", "res.headers['set-cookie']"], censor: "[REDACTED]" },
    formatters: { log: (object: Record<string, unknown>) => redactFields(object) as Record<string, unknown> },
  };
  if (options.stream) return pino(config, options.stream);
  return pino({ ...config, ...(environment === "development" ? {
    transport: { target: "pino-pretty", options: { colorize: process.stdout.isTTY === true } },
  } : {}) });
}

let instance: Logger | undefined;
// Delay creation until startup has loaded dotenv, including when config validation fails.
export function getLogger() { return instance ??= createLogger(); }

export function requestError(error: unknown) {
  // Error messages can contain submitted values (including Zod/driver details).
  // Record class/code and development frames without the raw message or payload.
  const failure = error instanceof Error ? error : new Error("Unknown error");
  const code = typeof error === "object" && error !== null && "code" in error
    && (typeof error.code === "string" || typeof error.code === "number") ? error.code : undefined;
  return { type: failure.name, ...(code === undefined ? {} : { code }),
    ...(process.env.NODE_ENV !== "production" && failure.stack ? { stack: safeText(failure.stack.split("\n").slice(1).join("\n")) } : {}) };
}
