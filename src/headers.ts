import { GATEWAY_HEADER_PREFIX } from "./names.js";

/** RFC 9110 section 7.6.1: meant for the next hop only. */
const HOP_BY_HOP = [
  "connection",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

/** Headers by which a caller could claim an address, a path or a method that the gateway did not check. */
const CLAIMS = [
  "client-ip",
  "expect",
  "fastly-client-ip",
  "forwarded",
  "host",
  "remote-user",
  "true-client-ip",
  "x-client-ip",
  "x-cluster-client-ip",
  "x-forwarded",
  "x-host",
  "x-http-method",
  "x-http-method-override",
  "x-method-override",
  "x-originating-ip",
  "x-real-ip",
  "x-request-id",
  "x-rewrite-url",
  "x-scheme",
];
const CLAIM_PREFIXES = [
  GATEWAY_HEADER_PREFIX,
  "cf-",
  "proxy-",
  "x-forwarded-",
  "x-original-",
  "x-remote-",
  "wl-proxy-",
];

/** CGI and WSGI servers read `x_gateway_secret` as `x-gateway-secret`. */
const comparable = (name: string) =>
  name.toLowerCase().replace(/[^a-z0-9]/g, "-");

const isClaim = (name: string) =>
  CLAIMS.includes(name) ||
  CLAIM_PREFIXES.some((prefix) => name.startsWith(prefix));

const isGatewayName = (name: string) => name.startsWith(GATEWAY_HEADER_PREFIX);

function headersWithout(
  from: Headers,
  isDropped: (comparableName: string) => boolean,
): Headers {
  const connection = (from.get("connection") ?? "").toLowerCase().split(",");
  const forNextHop = new Set([
    ...HOP_BY_HOP,
    ...connection.map((name) => name.trim()),
  ]);
  const kept = [...from].filter(
    ([name]) => !forNextHop.has(name) && !isDropped(comparable(name)),
  );
  return new Headers(kept);
}

export const requestHeadersOf = (from: Headers): Headers =>
  headersWithout(from, isClaim);

export const answerHeadersOf = (from: Headers): Headers =>
  headersWithout(from, isGatewayName);

/** Instructions to shared caches that outrank `cache-control`. */
const SHARED_CACHE_HEADERS = [
  "cdn-cache-control",
  "cloudflare-cdn-cache-control",
  "surrogate-control",
];

/** Keeps an answer that took a key or a token out of every shared cache, which would give it to anyone. */
export function keepPrivate(headers: Headers): void {
  for (const name of SHARED_CACHE_HEADERS) headers.delete(name);
  const kept = (headers.get("cache-control") ?? "")
    .split(",")
    .map((directive) => directive.trim())
    .filter((directive) => directive !== "")
    .filter((directive) => !/^(public|private|s-maxage)\b/i.test(directive));
  headers.set("cache-control", ["private", ...kept].join(", "));
}
