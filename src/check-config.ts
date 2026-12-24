import { isSameAccess } from "./access.js";
import {
  ACCESS_KINDS,
  JWT_ALGORITHMS,
  LIMIT_PERIODS,
  METHODS,
} from "./closed-sets.js";
import type {
  Access,
  Cors,
  GatewayConfig,
  JwtAccess,
  Limit,
  Route,
} from "./config.js";
import { BINDINGS, RESERVED_PREFIX } from "./names.js";

const MAX_KEY_CACHE_SECONDS = 60;
const MAX_ORIGIN_TIMEOUT_SECONDS = 600;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const PREFIX = /^\/$|^(\/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)+$/;
const BINDING = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME = /^[A-Za-z0-9-]+$/;

const GATEWAY_SETTINGS = [
  "routes",
  "keyCacheSeconds",
] as const satisfies (keyof GatewayConfig)[];
const ROUTE_SETTINGS = [
  "prefix",
  "origin",
  "removePrefix",
  "methods",
  "maxBodyBytes",
  "access",
  "limits",
  "cors",
  "websocket",
  "originSecret",
  "originTimeoutSeconds",
] as const satisfies (keyof Route)[];
const LIMITS_SETTINGS = [
  "perAddress",
  "perCaller",
] as const satisfies (keyof NonNullable<Route["limits"]>)[];
const LIMIT_SETTINGS = [
  "binding",
  "periodSeconds",
] as const satisfies (keyof Limit)[];
const CORS_SETTINGS = [
  "origins",
  "allowHeaders",
  "exposeHeaders",
  "credentials",
] as const satisfies (keyof Cors)[];
const ACCESS_SETTINGS = {
  open: ["kind"],
  key: ["kind"],
  jwt: ["kind", "jwksUrl", "issuer", "audience", "algorithms"],
} as const satisfies Record<Access["kind"], readonly string[]>;

/** A Worker's bundler does not check types, and a misspelt limit would be no limit. */
function* unknownSettings(
  value: object | undefined,
  known: readonly string[],
  where = "",
) {
  for (const name of Object.keys(value ?? {})) {
    if (!known.includes(name)) yield `${where}${name} is not a setting`;
  }
}

const isOneOf = (set: readonly unknown[], value: unknown) =>
  set.includes(value);
const isWholeNumber = (value: number, min: number, max: number) =>
  Number.isSafeInteger(value) && value >= min && value <= max;

/** An https URL, or http on this machine for local work. */
function secureUrlOf(text: string): URL | null {
  if (!URL.canParse(text)) return null;
  const url = new URL(text);
  const isLocal =
    url.protocol === "http:" && LOCAL_HOSTS.includes(url.hostname);
  const hasLogin = url.username !== "" || url.password !== "";
  return (url.protocol === "https:" || isLocal) && !hasLogin ? url : null;
}

/** `o.example.com.` is the same server as `o.example.com`, and would not compare as such. */
function isOrigin(text: string): boolean {
  const url = secureUrlOf(text);
  return url?.origin === text && !url.hostname.endsWith(".");
}

function* limitErrors(limit: Limit | undefined, name: string) {
  if (limit === undefined) return;
  yield* unknownSettings(limit, LIMIT_SETTINGS, `${name}.`);
  if (!BINDING.test(limit.binding)) yield `${name} needs a binding name`;
  if (!isOneOf(LIMIT_PERIODS, limit.periodSeconds)) {
    yield `${name}.periodSeconds must be ${LIMIT_PERIODS.join(" or ")}`;
  }
}

function* tokenErrors(access: JwtAccess) {
  const { jwksUrl, issuer, audience, algorithms } = access;
  if (secureUrlOf(jwksUrl) === null) yield "jwksUrl must be an https address";
  if (!issuer) yield "issuer is missing";
  if (!audience) yield "audience is missing";
  const isKnown = algorithms?.every((name) => isOneOf(JWT_ALGORITHMS, name));
  if (!algorithms?.length || !isKnown) {
    yield `algorithms must be some of ${JWT_ALGORITHMS.join(", ")}`;
  }
}

function* corsErrors(cors: Cors | undefined) {
  if (cors === undefined) return;
  yield* unknownSettings(cors, CORS_SETTINGS, "cors.");
  const { origins, credentials, allowHeaders = [], exposeHeaders = [] } = cors;
  if (origins === "*" && credentials) {
    yield 'cors.credentials needs a list of origins, not "*"';
  }
  if (origins !== "*" && !origins?.every(isOrigin)) {
    yield "cors.origins must be origins such as https://app.example.com";
  }
  if (![...allowHeaders, ...exposeHeaders].every((n) => HEADER_NAME.test(n))) {
    yield "cors names a header that is not one";
  }
}

function* accessErrors({ access, limits }: Route) {
  if (!isOneOf(ACCESS_KINDS, access?.kind)) {
    yield `access.kind must be one of ${ACCESS_KINDS.join(", ")}`;
    return;
  }
  yield* unknownSettings(access, ACCESS_SETTINGS[access.kind], "access.");
  yield* unknownSettings(limits, LIMITS_SETTINGS, "limits.");
  if (access.kind === "jwt") yield* tokenErrors(access);
  if (access.kind === "key" && !limits?.perAddress) {
    yield "limits.perAddress is needed, since every unknown key costs a look into the key store";
  }
  if (access.kind === "open" && limits?.perCaller) {
    yield "limits.perCaller needs a key or a token, and this route is open";
  }
  yield* limitErrors(limits?.perAddress, "limits.perAddress");
  yield* limitErrors(limits?.perCaller, "limits.perCaller");
}

function* routeErrors(route: Route) {
  yield* unknownSettings(route, ROUTE_SETTINGS);
  const { prefix, methods, originSecret, originTimeoutSeconds = 1 } = route;
  if (!PREFIX.test(prefix)) {
    yield "prefix must be a path such as /rest, with no slash at the end";
  }
  if (prefix.toLowerCase().split("/")[1] === RESERVED_PREFIX.slice(1)) {
    yield `${RESERVED_PREFIX} belongs to the gateway`;
  }
  if (!isOrigin(route.origin)) {
    yield "origin must be an https address with no path";
  }
  if (!methods?.length || !methods.every((name) => isOneOf(METHODS, name))) {
    yield `methods must be some of ${METHODS.join(", ")}`;
  }
  if (!isWholeNumber(route.maxBodyBytes, 0, Number.MAX_SAFE_INTEGER)) {
    yield "maxBodyBytes must be a whole number";
  }
  if (!isWholeNumber(originTimeoutSeconds, 1, MAX_ORIGIN_TIMEOUT_SECONDS)) {
    yield `originTimeoutSeconds must be 1 to ${MAX_ORIGIN_TIMEOUT_SECONDS}`;
  }
  if (originSecret !== undefined && !BINDING.test(originSecret)) {
    yield "originSecret must be the name of a secret, not the secret";
  }
  if (
    isOneOf(Object.values(BINDINGS), originSecret) &&
    originSecret !== BINDINGS.originSecret
  ) {
    yield `originSecret must not be ${originSecret}: the server would get it`;
  }
  yield* accessErrors(route);
  yield* corsErrors(route.cors);
}

/** With its prefix removed, a route reaches every path of its server, so also those another route guards. */
function* unguardedErrors(route: Route, routes: readonly Route[]) {
  if (!route.removePrefix) return;
  for (const other of routes) {
    const isGuarded =
      other.origin === route.origin &&
      other.access.kind !== "open" &&
      !isSameAccess(other.access, route.access);
    if (isGuarded) {
      yield `removePrefix would open what ${other.prefix} guards on the same server`;
    }
  }
}

/** Throws with everything that is wrong, so a bad file stops the deploy and not a request. */
export function checkConfig(config: GatewayConfig): void {
  const { routes, keyCacheSeconds = 0 } = config;
  const errors: string[] = [...unknownSettings(config, GATEWAY_SETTINGS)];
  if (!routes?.length) errors.push("routes is empty");
  if (!isWholeNumber(keyCacheSeconds, 0, MAX_KEY_CACHE_SECONDS)) {
    errors.push(`keyCacheSeconds must be 0 to ${MAX_KEY_CACHE_SECONDS}`);
  }
  const seen = new Set<string>();
  for (const route of routes ?? []) {
    const prefix = String(route.prefix).toLowerCase();
    if (seen.has(prefix)) errors.push(`${route.prefix}: used twice`);
    seen.add(prefix);
    for (const error of routeErrors(route)) {
      errors.push(`${route.prefix}: ${error}`);
    }
  }
  // This compares routes, so each has to be well formed first.
  if (!errors.length) {
    for (const route of routes) {
      for (const error of unguardedErrors(route, routes)) {
        errors.push(`${route.prefix}: ${error}`);
      }
    }
  }
  if (errors.length) {
    throw new Error(`The gateway's config is not valid:\n${errors.join("\n")}`);
  }
}
