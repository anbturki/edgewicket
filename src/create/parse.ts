import {
  JWT_ALGORITHMS,
  type JwtAlgorithm,
  LIMIT_PERIODS,
  type LimitPeriod,
} from "../closed-sets.js";
import { UsageError } from "../usage-error.js";

/** What a workers.dev address takes. */
const WORKER_NAME = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_REQUESTS = 1_000_000_000;

export function parseName(text: string): string {
  if (WORKER_NAME.test(text)) return text;
  throw new UsageError(
    "The name takes lower-case letters, digits and dashes, 63 at most.",
  );
}

export function parseRequests(text: string): number {
  const requests = Number(text);
  const isInRange = requests >= 1 && requests <= MAX_REQUESTS;
  if (Number.isSafeInteger(requests) && isInRange) return requests;
  throw new UsageError("A limit is a whole number of requests, 1 or more.");
}

export function parsePeriod(text: string): LimitPeriod {
  const period = LIMIT_PERIODS.find((seconds) => String(seconds) === text);
  if (period !== undefined) return period;
  throw new UsageError(
    `The period of a limit is ${LIMIT_PERIODS.join(" or ")} seconds.`,
  );
}

export function parseAlgorithms(text: string): readonly JwtAlgorithm[] {
  return text.split(",").map((part) => {
    const algorithm = JWT_ALGORITHMS.find((name) => name === part.trim());
    if (algorithm !== undefined) return algorithm;
    throw new UsageError(`An algorithm is one of ${JWT_ALGORITHMS.join(", ")}`);
  });
}

export function parseRequired(text: string): string {
  if (text !== "") return text;
  throw new UsageError("This one is needed.");
}

/** Drops the slash that a copied address ends with. The gateway's own check does the rest. */
export function parseOrigin(text: string): string {
  const withoutSlash = text.replace(/\/$/, "");
  const isBare =
    URL.canParse(text) && new URL(text).origin === withoutSlash.toLowerCase();
  return isBare ? withoutSlash.toLowerCase() : text;
}
