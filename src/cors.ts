import type { AccessKind } from "./closed-sets.js";
import type { Cors, Route } from "./config.js";
import { HEADERS } from "./names.js";
import { Refusal } from "./problem.js";

const PREFLIGHT_SECONDS = "600";
const EXPOSED = [HEADERS.requestId, "retry-after"];
const ACCESS_HEADERS: Readonly<Record<AccessKind, readonly string[]>> = {
  open: [],
  key: [HEADERS.key],
  jwt: ["authorization"],
};

const allows = ({ origins }: Cors, origin: string) =>
  origins === "*" || origins.includes(origin);

export function isPreflight({ method, headers }: Request): boolean {
  return (
    method === "OPTIONS" &&
    headers.has("origin") &&
    headers.has("access-control-request-method")
  );
}

/** Browsers do not apply CORS to WebSockets, so the gateway has to. */
export function refuseForeignSocket(route: Route, request: Request): void {
  const origin = request.headers.get("origin");
  if (route.cors === undefined || origin === null) return;
  if (!allows(route.cors, origin)) throw new Refusal("cors_origin_not_allowed");
}

export function preflightAnswer(route: Route, cors: Cors, request: Request) {
  if (!allows(cors, request.headers.get("origin") ?? "")) {
    throw new Refusal("cors_origin_not_allowed");
  }
  const headers = [
    "content-type",
    ...ACCESS_HEADERS[route.access.kind],
    ...(cors.allowHeaders ?? []),
  ];
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-methods": route.methods.join(", "),
      "access-control-allow-headers": headers.join(", "),
      "access-control-max-age": PREFLIGHT_SECONDS,
    },
  });
}

/** Replaces whatever the origin said about CORS with what the route says. */
export function setCorsHeaders(headers: Headers, cors: Cors, request: Request) {
  for (const name of [
    "access-control-allow-origin",
    "access-control-allow-credentials",
    "access-control-expose-headers",
  ]) {
    headers.delete(name);
  }
  headers.append("vary", "origin");
  const origin = request.headers.get("origin");
  if (origin === null || !allows(cors, origin)) return;
  headers.set(
    "access-control-allow-origin",
    cors.origins === "*" ? "*" : origin,
  );
  if (cors.credentials) headers.set("access-control-allow-credentials", "true");
  const exposed = [...EXPOSED, ...(cors.exposeHeaders ?? [])];
  headers.set("access-control-expose-headers", exposed.join(", "));
}
