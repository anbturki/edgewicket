import type { AccessKind } from "../closed-sets.js";
import type { Access, JwtAccess } from "../config.js";
import {
  parseAlgorithms,
  parseName,
  parseOrigin,
  parsePeriod,
  parseRequests,
  parseRequired,
} from "./parse.js";
import { type Backend, type Limits, type Plan, routesOf } from "./project.js";
import { type Choice, print, type Terminal } from "./terminal.js";

export const DEFAULTS = {
  perAddress: "300",
  perCaller: "100",
  periodSeconds: "60",
  algorithms: "RS256",
} as const;

const ACCESS_CHOICES: readonly Choice<AccessKind>[] = [
  { value: "key", label: "Callers with an API key you create" },
  { value: "jwt", label: "Callers with a token (JWT) from your sign-in" },
  { value: "open", label: "Everyone" },
];

async function askTokens({ ask }: Terminal): Promise<JwtAccess> {
  return {
    kind: "jwt",
    jwksUrl: await ask(
      "Where the issuer publishes its public keys, such as https://issuer.example.com/.well-known/jwks.json",
      parseRequired,
    ),
    issuer: await ask("What `iss` of a token must be", parseRequired),
    audience: await ask("What `aud` of a token must be", parseRequired),
    algorithms: await ask(
      "Algorithms, with a comma between them",
      parseAlgorithms,
      DEFAULTS.algorithms,
    ),
  };
}

async function askAccess(
  terminal: Terminal,
  known: readonly Backend[],
): Promise<Access> {
  const kind = await terminal.choose("Who may call it?", ACCESS_CHOICES);
  if (kind !== "jwt") return { kind };
  const earlier = known.find(({ access }) => access.kind === "jwt");
  return earlier?.access ?? askTokens(terminal);
}

async function askBackend(
  terminal: Terminal,
  known: readonly Backend[],
): Promise<Backend> {
  const prefix = await terminal.ask(
    "Public path, such as /orders",
    parseRequired,
  );
  const origin = await terminal.ask(
    "Server behind it, such as https://orders.example.com",
    parseOrigin,
  );
  const access = await askAccess(terminal, known);
  const removePrefix = await terminal.choose("Which path does it get?", [
    { value: false, label: `The whole path, such as ${prefix}/7` },
    { value: true, label: `The path without ${prefix}, such as /7` },
  ]);
  return { prefix, origin, access, removePrefix };
}

async function askValidBackend(
  terminal: Terminal,
  known: readonly Backend[],
): Promise<Backend> {
  while (true) {
    const backend = await askBackend(terminal, known);
    try {
      routesOf([...known, backend], parsePeriod(DEFAULTS.periodSeconds));
      return backend;
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      print(`\n${error.message}\nLet us do this backend again.`);
    }
  }
}

async function askBackends(terminal: Terminal): Promise<readonly Backend[]> {
  const backends: Backend[] = [];
  do {
    print(`\nBackend ${backends.length + 1}`);
    backends.push(await askValidBackend(terminal, backends));
  } while (await terminal.confirm("Another backend?"));
  return backends;
}

async function askLimits(
  { ask }: Terminal,
  backends: readonly Backend[],
): Promise<Limits> {
  print("\nRate limits. Cloudflare counts them approximately.");
  const periodSeconds = await ask(
    "Seconds in which requests are counted, 10 or 60",
    parsePeriod,
    DEFAULTS.periodSeconds,
  );
  const perAddress = await ask(
    `Requests in ${periodSeconds} seconds from one client address`,
    parseRequests,
    DEFAULTS.perAddress,
  );
  const hasCallers = backends.some(({ access }) => access.kind !== "open");
  if (!hasCallers) {
    const perCaller = parseRequests(DEFAULTS.perCaller);
    return { periodSeconds, perAddress, perCaller };
  }
  const perCaller = await ask(
    `Requests in ${periodSeconds} seconds from one key or token user`,
    parseRequests,
    DEFAULTS.perCaller,
  );
  return { periodSeconds, perAddress, perCaller };
}

export async function askPlan(
  terminal: Terminal,
  suggestedName: string,
): Promise<Plan> {
  const name = await terminal.ask(
    "Name of the Worker. A deploy replaces a Worker of the same name",
    parseName,
    suggestedName,
  );
  const backends = await askBackends(terminal);
  return { name, backends, limits: await askLimits(terminal, backends) };
}
