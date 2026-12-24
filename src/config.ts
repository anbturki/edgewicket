import type { JwtAlgorithm, LimitPeriod, Method } from "./closed-sets.js";

export interface JwtAccess {
  readonly kind: "jwt";
  /** Where the issuer publishes its public keys, an https address. */
  readonly jwksUrl: string;
  readonly issuer: string;
  readonly audience: string;
  readonly algorithms: readonly JwtAlgorithm[];
}

export type Access =
  | { readonly kind: "open" }
  | { readonly kind: "key" }
  | JwtAccess;

/** A rate limiting binding of the Worker. The number of requests is set there. */
export interface Limit {
  readonly binding: string;
  /** The binding's own period. It becomes the `Retry-After` of a refusal. */
  readonly periodSeconds: LimitPeriod;
}

export interface Cors {
  /** Origins such as `https://app.example.com`, or `"*"` for any. */
  readonly origins: readonly string[] | "*";
  /** Request headers a page may send besides `content-type` and the one its access needs. */
  readonly allowHeaders?: readonly string[];
  /** Answer headers a page may read besides `x-request-id` and `retry-after`. */
  readonly exposeHeaders?: readonly string[];
  /** Whether a page may send cookies. Not possible with `"*"`. */
  readonly credentials?: boolean;
}

export interface Route {
  /** A path such as `/rest`. It matches itself and everything below it; the longest match wins. */
  readonly prefix: string;
  /** The server behind it, such as `https://rest.internal.example.com`, with no path. */
  readonly origin: string;
  /** Whether the origin gets the path without the prefix. Default `false`. */
  readonly removePrefix?: boolean;
  readonly methods: readonly Method[];
  readonly maxBodyBytes: number;
  readonly access: Access;
  readonly limits?: {
    /** Counted for each client address, before its key or token is checked. */
    readonly perAddress?: Limit;
    /** Counted for each API key, or each user of a token. */
    readonly perCaller?: Limit;
  };
  /** Left out, the origin answers CORS itself. */
  readonly cors?: Cors;
  /** Whether WebSocket connections pass. Default `false`. */
  readonly websocket?: boolean;
  /** The secret of the Worker that proves a request came through the gateway. Default `ORIGIN_SECRET`. */
  readonly originSecret?: string;
  /** How long the origin may take to begin its answer. Default 30. */
  readonly originTimeoutSeconds?: number;
}

export interface GatewayConfig {
  readonly routes: readonly Route[];
  /** How long a checked key is trusted before it is looked up again, so the longest a revoked key still works. 0 to 60, default 10. */
  readonly keyCacheSeconds?: number;
}
