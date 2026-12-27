import { parseArgs } from "node:util";
import type { Access, JwtAccess } from "../config.js";
import { UsageError } from "../usage-error.js";
import {
  parseAlgorithms,
  parseName,
  parseOrigin,
  parsePeriod,
  parseRequests,
} from "./parse.js";
import type { Backend, Plan } from "./project.js";
import { DEFAULTS } from "./questions.js";

export const CREATE_USAGE = `Makes the project of a gateway, which you run and deploy yourself.

  edgewicket create [folder]              asks for what it needs
  edgewicket create <folder> <settings>   asks nothing

  --open <path>=<server>     a backend open to everyone, such as /hello=https://hello.example.com
  --key <path>=<server>      a backend for callers with an API key
  --token <path>=<server>    a backend for callers with a token (JWT)
  --remove-prefix <path>     give the backend of this path the rest of the path only
  --jwks-url <address>       for --token: where the issuer publishes its public keys
  --issuer <text>            for --token: what \`iss\` must be
  --audience <text>          for --token: what \`aud\` must be
  --algorithms <list>        for --token: such as RS256,ES256 (${DEFAULTS.algorithms})
  --address-limit <number>   requests in a period from one client address (${DEFAULTS.perAddress})
  --caller-limit <number>    requests in a period from one key or token user (${DEFAULTS.perCaller})
  --limit-period <seconds>   10 or 60 (${DEFAULTS.periodSeconds})
  --name <name>              name of the Worker (the folder's name)
  --no-sign-in-check         do not ask wrangler about the Cloudflare sign-in
  --no-install               do not run npm install

--open, --key, --token and --remove-prefix can be given more than once.
`;

const text = { type: "string" } as const;
const list = { type: "string", multiple: true } as const;
const flag = { type: "boolean" } as const;

const parse = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      open: list,
      key: list,
      token: list,
      "remove-prefix": list,
      "jwks-url": text,
      issuer: text,
      audience: text,
      algorithms: text,
      "address-limit": text,
      "caller-limit": text,
      "limit-period": text,
      name: text,
      "no-sign-in-check": flag,
      "no-install": flag,
      help: { type: "boolean", short: "h" },
    },
  });
type Values = ReturnType<typeof parse>["values"];

export interface Settings {
  readonly folder?: string;
  readonly values: Values;
  readonly wantsHelp: boolean;
  readonly checksSignIn: boolean;
  readonly installs: boolean;
  /** Whether the project was described in flags, so that nothing is asked. */
  readonly isComplete: boolean;
}

const SWITCHES = ["no-sign-in-check", "no-install", "help"];

export function readFlags(args: string[]): Settings {
  const { values, positionals } = parse(args);
  const [folder, ...rest] = positionals;
  if (rest.length) throw new UsageError(`Name one folder.\n\n${CREATE_USAGE}`);
  const isComplete = Object.keys(values).some((n) => !SWITCHES.includes(n));
  if (isComplete && folder === undefined) {
    throw new UsageError(`Name the folder.\n\n${CREATE_USAGE}`);
  }
  return {
    folder,
    values,
    isComplete,
    wantsHelp: values.help === true,
    checksSignIn: values["no-sign-in-check"] !== true,
    installs: values["no-install"] !== true,
  };
}

function tokenAccessOf(values: Values): JwtAccess {
  const { "jwks-url": jwksUrl, issuer, audience, algorithms } = values;
  if (!jwksUrl || !issuer || !audience) {
    throw new UsageError("--token needs --jwks-url, --issuer and --audience.");
  }
  return {
    kind: "jwt",
    jwksUrl,
    issuer,
    audience,
    algorithms: parseAlgorithms(algorithms ?? DEFAULTS.algorithms),
  };
}

function backendsOf(values: Values): readonly Backend[] {
  const removed = values["remove-prefix"] ?? [];
  const read = (pairs: readonly string[] | undefined, access: Access) =>
    (pairs ?? []).map((pair) => {
      const at = pair.indexOf("=");
      if (at < 1) {
        throw new UsageError(`"${pair}" is not <path>=<server>.`);
      }
      const prefix = pair.slice(0, at);
      const origin = parseOrigin(pair.slice(at + 1));
      return { prefix, origin, access, removePrefix: removed.includes(prefix) };
    });
  const backends = [
    ...read(values.open, { kind: "open" }),
    ...read(values.key, { kind: "key" }),
  ];
  if (values.token) backends.push(...read(values.token, tokenAccessOf(values)));
  const isKnown = (path: string) =>
    backends.some(({ prefix }) => prefix === path);
  const stray = removed.find((path) => !isKnown(path));
  if (stray !== undefined) {
    throw new UsageError(
      `--remove-prefix ${stray} is not a path of a backend.`,
    );
  }
  if (!backends.length) {
    throw new UsageError("Give a backend with --open, --key or --token.");
  }
  return backends;
}

export function planOf(values: Values, suggestedName: string): Plan {
  return {
    name: parseName(values.name ?? suggestedName),
    backends: backendsOf(values),
    limits: {
      perAddress: parseRequests(values["address-limit"] ?? DEFAULTS.perAddress),
      perCaller: parseRequests(values["caller-limit"] ?? DEFAULTS.perCaller),
      periodSeconds: parsePeriod(
        values["limit-period"] ?? DEFAULTS.periodSeconds,
      ),
    },
  };
}
