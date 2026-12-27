import { randomBytes, randomInt } from "node:crypto";
import { lstat, mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { checkConfig } from "../check-config.js";
import type { LimitPeriod, Method } from "../closed-sets.js";
import type { Access, Route } from "../config.js";
import { BINDINGS } from "../names.js";
import { UsageError } from "../usage-error.js";
import { EDGEWICKET_VERSION, WRANGLER_RANGE } from "./versions.js";

export const LOCAL_URL = "http://127.0.0.1:3460";
export const PRODUCTION_VARS = "production.vars";

const COMPATIBILITY_DATE = "2026-12-08";
const DEFAULT_METHODS: readonly Method[] = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
];
const DEFAULT_MAX_BODY_BYTES = 1_000_000;
const LIMIT_BINDINGS = {
  perAddress: "ADDRESS_LIMIT",
  perCaller: "CALLER_LIMIT",
} as const;
const SECRET_BYTES = 32;
const SECRET_FILE_MODE = 0o600;
/** A namespace_id is shared by all Workers of an account, so two gateways must not get the same one. */
const NAMESPACE_IDS = { min: 100_000, max: 2_000_000_000 } as const;

export interface Backend {
  readonly prefix: string;
  readonly origin: string;
  readonly access: Access;
  readonly removePrefix: boolean;
}

export interface Limits {
  readonly perAddress: number;
  readonly perCaller: number;
  readonly periodSeconds: LimitPeriod;
}

export interface Plan {
  readonly name: string;
  readonly backends: readonly Backend[];
  readonly limits: Limits;
}

const isMissing = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

export async function checkFolder(folder: string): Promise<void> {
  const found = await lstat(folder).catch((error: unknown) => {
    if (isMissing(error)) return null;
    throw error;
  });
  if (found === null) return;
  if (!found.isDirectory()) {
    throw new UsageError(`${folder} is there already, and is not a folder.`);
  }
  if ((await readdir(folder)).length > 0) {
    throw new UsageError(`${folder} is not empty. Name a new folder.`);
  }
}

function routeOf(backend: Backend, periodSeconds: LimitPeriod): Route {
  const { prefix, origin, removePrefix, access } = backend;
  const perAddress = { binding: LIMIT_BINDINGS.perAddress, periodSeconds };
  const perCaller = { binding: LIMIT_BINDINGS.perCaller, periodSeconds };
  return {
    prefix,
    origin,
    removePrefix,
    methods: DEFAULT_METHODS,
    maxBodyBytes: DEFAULT_MAX_BODY_BYTES,
    access,
    limits: access.kind === "open" ? { perAddress } : { perAddress, perCaller },
  };
}

/** Throws with everything that is wrong, as the gateway itself would at its start. */
export function routesOf(
  backends: readonly Backend[],
  periodSeconds: LimitPeriod,
): readonly Route[] {
  const routes = backends.map((backend) => routeOf(backend, periodSeconds));
  checkConfig({ routes });
  return routes;
}

function configText(routes: readonly Route[]): string {
  const settings = JSON.stringify({ routes }, null, 2);
  const unquoted = settings.replace(/^( *)"([A-Za-z]+)":/gm, "$1$2:");
  return `import type { GatewayConfig } from "edgewicket";

export default ${unquoted} satisfies GatewayConfig;
`;
}

const WORKER_TEXT = `import { createGateway, KeyStore } from "edgewicket";
import config from "./gateway.config.ts";

export { KeyStore };
export default createGateway(config);
`;

function secretsOf({ backends }: Plan): string[] {
  const takesKeys = backends.some(({ access }) => access.kind === "key");
  const { originSecret, adminToken } = BINDINGS;
  return takesKeys ? [originSecret, adminToken] : [originSecret];
}

function wranglerText(plan: Plan): string {
  const { perAddress, perCaller, periodSeconds } = plan.limits;
  const firstId = randomInt(NAMESPACE_IDS.min, NAMESPACE_IDS.max);
  const settings = {
    $schema: "node_modules/wrangler/config-schema.json",
    name: plan.name,
    main: "worker.ts",
    compatibility_date: COMPATIBILITY_DATE,
    preview_urls: false,
    secrets: { required: secretsOf(plan) },
    durable_objects: {
      bindings: [{ name: BINDINGS.keyStore, class_name: "KeyStore" }],
    },
    exports: { KeyStore: { type: "durable-object", storage: "sqlite" } },
    ratelimits: [
      {
        name: LIMIT_BINDINGS.perAddress,
        namespace_id: String(firstId),
        simple: { limit: perAddress, period: periodSeconds },
      },
      {
        name: LIMIT_BINDINGS.perCaller,
        namespace_id: String(firstId + 1),
        simple: { limit: perCaller, period: periodSeconds },
      },
    ],
    observability: { enabled: true, logs: { invocation_logs: false } },
  };
  return `// A namespace_id is shared by all Workers of an account: keep these numbers to this one.
// invocation_logs stays off: Cloudflare's own line for each request holds its full address.
${JSON.stringify(settings, null, 2)}
`;
}

function packageText(name: string): string {
  const { hostname, port } = new URL(LOCAL_URL);
  const settings = {
    name,
    private: true,
    type: "module",
    scripts: {
      dev: `wrangler dev --ip ${hostname} --port ${port}`,
      check: "wrangler deploy --dry-run",
      deploy: `wrangler deploy --secrets-file ${PRODUCTION_VARS}`,
    },
    dependencies: { edgewicket: EDGEWICKET_VERSION },
    devDependencies: { wrangler: WRANGLER_RANGE },
  };
  return `${JSON.stringify(settings, null, 2)}\n`;
}

function secretsText(plan: Plan): string {
  const lines = secretsOf(plan).map(
    (name) => `${name}=${randomBytes(SECRET_BYTES).toString("hex")}\n`,
  );
  return lines.join("");
}

export async function writeProject(folder: string, plan: Plan): Promise<void> {
  const routes = routesOf(plan.backends, plan.limits.periodSeconds);
  await checkFolder(folder);
  await mkdir(folder, { recursive: true });
  const write = (file: string, text: string, mode?: number) =>
    writeFile(join(folder, file), text, { flag: "wx", mode });
  await write(".gitignore", "node_modules\n.wrangler\n*.vars\n.env*\n");
  await write(".dev.vars", secretsText(plan), SECRET_FILE_MODE);
  await write(PRODUCTION_VARS, secretsText(plan), SECRET_FILE_MODE);
  await write("package.json", packageText(plan.name));
  await write("wrangler.jsonc", wranglerText(plan));
  await write("gateway.config.ts", configText(routes));
  await write("worker.ts", WORKER_TEXT);
}
