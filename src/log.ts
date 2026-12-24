const LEVELS = ["info", "warn", "error"] as const;
type Level = (typeof LEVELS)[number];

/** One JSON line. Workers Logs reads the console; nothing else in the gateway writes to it. */
export function log(
  level: Level,
  message: string,
  fields: Readonly<Record<string, unknown>>,
): void {
  console[level](JSON.stringify({ level, message, ...fields }));
}

/** Why something failed, in the words of the runtime, never a request's. */
export function reasonOf(error: unknown): string {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  return cause instanceof Error ? `${cause.name}: ${cause.message}` : "unknown";
}
