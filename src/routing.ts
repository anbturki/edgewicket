import { isSameAccess } from "./access.js";
import type { Route } from "./config.js";
import { Refusal } from "./problem.js";

const ESCAPE = /%[0-9A-Fa-f]{2}/g;
const ESCAPES = /(?:%[0-9A-Fa-f]{2})+/g;
const UNRESERVED = /[A-Za-z0-9._~-]/;
const MAX_DECODES = 5;

/** RFC 3986 section 6.2.2: `%61` and `a` are the same, `%2F` and `/` are not. */
function withoutNeedlessEscapes(path: string): string {
  return path.replace(ESCAPE, (escaped) => {
    const character = String.fromCharCode(
      Number.parseInt(escaped.slice(1), 16),
    );
    return UNRESERVED.test(character) ? character : escaped.toUpperCase();
  });
}

function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    throw new Refusal("path_not_allowed");
  }
}

/** Decodes what can be decoded and leaves the rest, as many servers do. */
const leniently = (path: string) =>
  path.replace(ESCAPES, (escapes) => {
    const bytes = escapes.slice(1).split("%");
    return new TextDecoder().decode(
      Uint8Array.from(bytes, (byte) => Number.parseInt(byte, 16)),
    );
  });

/** The path as a server that decodes too often would read it. */
function fullyDecoded(path: string): string {
  let current = decoded(path);
  for (let count = 0; count < MAX_DECODES; count++) {
    const next = leniently(current);
    if (next === current) return current;
    current = next;
  }
  throw new Refusal("path_not_allowed");
}

/** A segment as the most forgiving servers compare it: any case, nothing from a `;`, `?` or `#` on, no spaces around it, no dots at the end. */
const looseSegment = (segment: string) =>
  segment
    .toLowerCase()
    .replace(/[;?#].*$/s, "")
    .replace(/^ +|[. ]+$/g, "");

function isSafe(path: string, plain: string): boolean {
  const segments = plain.split("/").slice(1);
  const hasEncodedSlash = segments.length !== path.split("/").length - 1;
  const hasEmptySegment = segments.slice(0, -1).includes("");
  // `..`, `;x` or a space: what some servers resolve or drop.
  const hasVanishingSegment = segments.some(
    (name) => name !== "" && looseSegment(name) === "",
  );
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these are what it refuses
  const hasOddCharacter = /[\\\u0000-\u001f\u007f]/.test(plain);
  return !(
    hasEncodedSlash ||
    hasEmptySegment ||
    hasVanishingSegment ||
    hasOddCharacter
  );
}

/**
 * The path to route and to forward, in one form. A form that an origin could
 * read as another path is refused, so what was checked is what is served.
 */
export function safePathOf(url: URL): { path: string; loosePath: string } {
  const path = withoutNeedlessEscapes(url.pathname);
  const plain = fullyDecoded(path);
  if (!isSafe(path, plain)) throw new Refusal("path_not_allowed");
  return { path, loosePath: plain.split("/").map(looseSegment).join("/") };
}

/** Whether a server that serves `/admin.json` as `/admin` would find `prefix` in the path. */
function holdsWithExtension(prefix: string, loosePath: string): boolean {
  const names = loosePath.split("/");
  return prefix
    .toLowerCase()
    .split("/")
    .every((name, at) => `${names[at]}.`.startsWith(`${name}.`));
}

export type FindRoute = (path: string, loosePath: string) => Route;

export function createRouter(routes: readonly Route[]): FindRoute {
  const byLength = [...routes].sort(
    (a, b) => b.prefix.length - a.prefix.length,
  );
  const holds = (prefix: string, path: string) =>
    prefix === "/" || path === prefix || path.startsWith(`${prefix}/`);

  return (path, loosePath) => {
    const route = byLength.find(({ prefix }) => holds(prefix, path));
    if (route === undefined) throw new Refusal("route_not_found");
    const looseRoute = byLength.find(({ prefix }) =>
      holds(prefix.toLowerCase(), loosePath),
    );
    if (looseRoute !== route) throw new Refusal("path_not_allowed");
    const isGuardedElsewhere = byLength.some(
      ({ prefix, access }) =>
        prefix.length > route.prefix.length &&
        access.kind !== "open" &&
        !isSameAccess(access, route.access) &&
        holdsWithExtension(prefix, loosePath),
    );
    if (isGuardedElsewhere) throw new Refusal("path_not_allowed");
    return route;
  };
}

const removedPrefixOf = ({ prefix, removePrefix }: Route) =>
  removePrefix && prefix !== "/" ? prefix : "";

export function originUrlOf(route: Route, path: string, search: string): URL {
  const rest = path.slice(removedPrefixOf(route).length);
  const url = new URL(route.origin);
  url.pathname = rest === "" ? "/" : rest;
  url.search = search;
  return url;
}

/** A redirect to the origin's own address, as the address a caller can reach. */
export function publicLocationOf(
  route: Route,
  location: string,
  { originUrl, publicUrl }: { originUrl: URL; publicUrl: URL },
): string {
  if (!URL.canParse(location, originUrl.href)) return location;
  const target = new URL(location, originUrl);
  if (target.origin !== originUrl.origin) return location;
  const path = `${removedPrefixOf(route)}${target.pathname}`;
  return `${publicUrl.origin}${path}${target.search}${target.hash}`;
}
