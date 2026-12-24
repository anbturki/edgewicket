import type { Limit } from "./config.js";
import type { Environment } from "./environment.js";
import { Refusal } from "./problem.js";

const IPV6_GROUPS = 8;
const NETWORK_GROUPS = 4;

/** One home or server has a whole IPv6 /64, so its addresses count as one. */
export function networkOf(address: string): string {
  const [head = "", tail] = address.split("::");
  if (!address.includes(":")) return address;
  const start = head === "" ? [] : head.split(":");
  const end = tail ? tail.split(":") : [];
  const missing = Math.max(0, IPV6_GROUPS - start.length - end.length);
  const groups = [...start, ...Array<string>(missing).fill("0"), ...end];
  return `${groups.slice(0, NETWORK_GROUPS).join(":")}::/64`;
}

export async function countRequest(
  limit: Limit | undefined,
  key: string,
  environment: Environment,
): Promise<void> {
  if (limit === undefined) return;
  const { success } = await environment.rateLimit(limit.binding).limit({ key });
  if (success) return;
  throw new Refusal("too_many_requests", {
    "retry-after": String(limit.periodSeconds),
  });
}
