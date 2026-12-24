import type { Environment } from "./environment.js";
import { hashOfKey, isKey } from "./key-format.js";
import { HEADERS } from "./names.js";
import { Refusal } from "./problem.js";

const DEFAULT_CACHE_SECONDS = 10;
const MAX_CACHED = 1000;
const CHALLENGE = { "www-authenticate": `GatewayKey header="${HEADERS.key}"` };

export interface KeyCheck {
  /** The id of the request's key. */
  callerOf(request: Request, environment: Environment): Promise<string>;
  forget(id: string): void;
}

/**
 * Asks the key store, and trusts its yes for `cacheSeconds` in this instance
 * of the Worker. A no is never kept, so a new key works at once.
 */
export function createKeyCheck(cacheSeconds = DEFAULT_CACHE_SECONDS): KeyCheck {
  const trusted = new Map<string, { id: string; until: number }>();

  function trust(hash: string, id: string, until: number) {
    const [oldest] = trusted.keys();
    if (trusted.size >= MAX_CACHED && oldest !== undefined) {
      trusted.delete(oldest);
    }
    trusted.delete(hash);
    trusted.set(hash, { id, until });
  }

  async function lookUp(hash: string, { keyStore }: Environment) {
    const until = Date.now() + cacheSeconds * 1000;
    const store = keyStore();
    try {
      const id = await store.find(hash);
      if (id !== null && cacheSeconds > 0) trust(hash, id, until);
      return id;
    } catch (cause) {
      throw new Refusal(
        "key_store_unavailable",
        { "retry-after": "5" },
        { cause },
      );
    }
  }

  return {
    async callerOf(request, environment) {
      const key = request.headers.get(HEADERS.key);
      if (key === null) throw new Refusal("key_required", CHALLENGE);
      if (!isKey(key)) throw new Refusal("key_invalid", CHALLENGE);
      const hash = await hashOfKey(key);
      const known = trusted.get(hash);
      if (known !== undefined && known.until > Date.now()) return known.id;
      trusted.delete(hash);
      const id = await lookUp(hash, environment);
      if (id === null) throw new Refusal("key_invalid", CHALLENGE);
      return id;
    },
    forget(id) {
      for (const [hash, key] of trusted) {
        if (key.id === id) trusted.delete(hash);
      }
    },
  };
}
