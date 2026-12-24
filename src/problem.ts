import { HEADERS } from "./names.js";

interface Problem {
  readonly status: number;
  readonly title: string;
  readonly detail: string;
}

export const PROBLEMS = {
  path_not_allowed: {
    status: 400,
    title: "Path not allowed",
    detail:
      "The path has an encoded slash, a dot segment, an empty segment or another form that servers read in different ways.",
  },
  body_invalid: {
    status: 400,
    title: "Body not valid",
    detail: "The body of this request is not what this call takes.",
  },
  body_broken: {
    status: 400,
    title: "Body incomplete",
    detail: "The body of this request ended before it was complete.",
  },
  key_required: {
    status: 401,
    title: "API key required",
    detail: `This route needs an API key in the ${HEADERS.key} header.`,
  },
  key_invalid: {
    status: 401,
    title: "API key not valid",
    detail: "The API key is unknown or was revoked.",
  },
  token_required: {
    status: 401,
    title: "Token required",
    detail: "This route needs a token: send `Authorization: Bearer <token>`.",
  },
  token_invalid: {
    status: 401,
    title: "Token not valid",
    detail: "The token is expired, or not one this route accepts.",
  },
  admin_token_invalid: {
    status: 401,
    title: "Admin token not valid",
    detail: "This call needs the gateway's admin token.",
  },
  cors_origin_not_allowed: {
    status: 403,
    title: "Origin not allowed",
    detail: "This route does not serve web pages from this origin.",
  },
  websocket_not_allowed: {
    status: 403,
    title: "WebSocket not allowed",
    detail: "This route does not take WebSocket connections.",
  },
  route_not_found: {
    status: 404,
    title: "Route not found",
    detail: "Nothing is served at this path.",
  },
  key_not_found: {
    status: 404,
    title: "Key not found",
    detail: "There is no key with this id.",
  },
  method_not_allowed: {
    status: 405,
    title: "Method not allowed",
    detail: "This route does not take this method.",
  },
  key_exists: {
    status: 409,
    title: "Key exists",
    detail: "This key is stored already.",
  },
  too_many_keys: {
    status: 409,
    title: "Too many keys",
    detail: "Revoke a key before you create another one.",
  },
  body_too_large: {
    status: 413,
    title: "Body too large",
    detail: "The body of this request is larger than this route takes.",
  },
  too_many_requests: {
    status: 429,
    title: "Too many requests",
    detail: "Wait for the time in Retry-After, then try again.",
  },
  internal: {
    status: 500,
    title: "Internal error",
    detail: "Something went wrong in the gateway.",
  },
  origin_unreachable: {
    status: 502,
    title: "Origin unreachable",
    detail: "The server behind this route could not be reached.",
  },
  gateway_misconfigured: {
    status: 503,
    title: "Gateway not configured",
    detail: "A setting of the gateway is missing. Its log names it.",
  },
  key_store_unavailable: {
    status: 503,
    title: "Key store unavailable",
    detail: "The API key could not be checked. Try again shortly.",
  },
  token_keys_unavailable: {
    status: 503,
    title: "Token keys unavailable",
    detail: "The token could not be checked. Try again shortly.",
  },
  origin_timeout: {
    status: 504,
    title: "Origin timeout",
    detail: "The server behind this route did not answer in time.",
  },
} as const satisfies Record<string, Problem>;

export type ProblemCode = keyof typeof PROBLEMS;

/** An answer the gateway gives in place of the origin's. */
export class Refusal extends Error {
  override readonly name = "Refusal";

  constructor(
    readonly code: ProblemCode,
    readonly headers: Readonly<Record<string, string>> = {},
    options?: ErrorOptions,
  ) {
    super(code, options);
  }
}

/** Problem details (RFC 9457): `code` is the part to act on. */
export function problemResponse({ code, headers }: Refusal): Response {
  const response = Response.json(
    { type: "about:blank", ...PROBLEMS[code], code },
    { status: PROBLEMS[code].status, headers },
  );
  response.headers.set("content-type", "application/problem+json");
  response.headers.set("cache-control", "no-store");
  return response;
}
