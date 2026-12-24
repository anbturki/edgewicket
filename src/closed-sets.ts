export const METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
] as const;
export type Method = (typeof METHODS)[number];

export const ACCESS_KINDS = ["open", "key", "jwt"] as const;
export type AccessKind = (typeof ACCESS_KINDS)[number];

/** Asymmetric only: a gateway that checks tokens must not be able to sign them. */
export const JWT_ALGORITHMS = [
  "ES256",
  "ES384",
  "ES512",
  "Ed25519",
  "EdDSA",
  "PS256",
  "PS384",
  "PS512",
  "RS256",
  "RS384",
  "RS512",
] as const;
export type JwtAlgorithm = (typeof JWT_ALGORITHMS)[number];

/** The only periods Cloudflare's rate limiting binding takes, in seconds. */
export const LIMIT_PERIODS = [10, 60] as const;
export type LimitPeriod = (typeof LIMIT_PERIODS)[number];
