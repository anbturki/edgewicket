/** Headers with this prefix belong to the gateway: a caller's copy never reaches an origin, and an origin's never reaches a caller. */
export const GATEWAY_HEADER_PREFIX = "x-gateway-";

export const HEADERS = {
  key: "x-gateway-key",
  secret: "x-gateway-secret",
  caller: "x-gateway-caller",
  issuer: "x-gateway-issuer",
  clientIp: "x-gateway-client-ip",
  requestId: "x-request-id",
} as const;

/** What the Worker's own settings call these bindings. */
export const BINDINGS = {
  keyStore: "KEY_STORE",
  adminToken: "ADMIN_TOKEN",
  originSecret: "ORIGIN_SECRET",
} as const;

export const RESERVED_PREFIX = "/_gateway";
export const HEALTH_PATH = `${RESERVED_PREFIX}/health`;
export const KEYS_PATH = `${RESERVED_PREFIX}/keys`;
