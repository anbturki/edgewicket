import type { GatewayConfig, Route } from "./config.js";
import type { KeyStore } from "./key-store.js";
import { BINDINGS } from "./names.js";
import { Refusal } from "./problem.js";

type KeyStoreStub = DurableObjectStub<KeyStore>;

const KEY_STORE_NAME = "keys";
/** Printable ASCII, so that it is safe in a header, and too long to guess. */
const SECRET = /^[\x21-\x7e]{32,}$/;

const isSecret = (value: unknown): value is string =>
  typeof value === "string" && SECRET.test(value);

const isRateLimit = (value: unknown): value is RateLimit =>
  typeof value === "object" && value !== null && "limit" in value;

const isKeyStore = (
  value: unknown,
): value is DurableObjectNamespace<KeyStore> =>
  typeof value === "object" && value !== null && "getByName" in value;

type Read = (name: string) => unknown;

function* adminTokenProblems(config: GatewayConfig, read: Read) {
  const adminToken = read(BINDINGS.adminToken);
  if (adminToken === undefined) return;
  const isShared = config.routes.some(
    (route) => read(route.originSecret ?? BINDINGS.originSecret) === adminToken,
  );
  if (isShared) {
    yield `${BINDINGS.adminToken} must differ from every secret a server gets`;
  }
  if (!isSecret(adminToken)) {
    yield `${BINDINGS.adminToken} must be 32 or more printable characters`;
  }
}

function* problemsOf(config: GatewayConfig, read: Read) {
  for (const route of config.routes) {
    const secret = route.originSecret ?? BINDINGS.originSecret;
    if (!isSecret(read(secret))) {
      yield `${secret} must be a secret of 32 or more printable characters`;
    }
    for (const limit of Object.values(route.limits ?? {})) {
      if (limit !== undefined && !isRateLimit(read(limit.binding))) {
        yield `${limit.binding} must be a rate limiting binding`;
      }
    }
  }
  const takesKeys = config.routes.some(({ access }) => access.kind === "key");
  if (takesKeys && !isKeyStore(read(BINDINGS.keyStore))) {
    yield `${BINDINGS.keyStore} must be a Durable Object binding`;
  }
  yield* adminTokenProblems(config, read);
}

/** The Worker's bindings, read by the names the config gives. */
export interface Environment {
  readonly problems: readonly string[];
  originSecretOf(route: Route): string;
  rateLimit(binding: string): RateLimit;
  keyStore(): KeyStoreStub;
  adminToken(): string | null;
}

export function environmentOf(config: GatewayConfig, env: object): Environment {
  const values = new Map<string, unknown>(Object.entries(env));
  const read = (name: string) => values.get(name);
  const misconfigured = () => new Refusal("gateway_misconfigured");

  return {
    problems: [...new Set(problemsOf(config, read))],
    originSecretOf(route) {
      const secret = read(route.originSecret ?? BINDINGS.originSecret);
      if (!isSecret(secret)) throw misconfigured();
      return secret;
    },
    rateLimit(binding) {
      const limiter = read(binding);
      if (!isRateLimit(limiter)) throw misconfigured();
      return limiter;
    },
    keyStore() {
      const store = read(BINDINGS.keyStore);
      if (!isKeyStore(store)) throw misconfigured();
      return store.getByName(KEY_STORE_NAME);
    },
    adminToken() {
      const token = read(BINDINGS.adminToken);
      return isSecret(token) ? token : null;
    },
  };
}
