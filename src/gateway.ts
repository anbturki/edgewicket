import { adminAnswer } from "./admin.js";
import { checkConfig } from "./check-config.js";
import { METHODS } from "./closed-sets.js";
import type { GatewayConfig, Route } from "./config.js";
import {
  isPreflight,
  preflightAnswer,
  refuseForeignSocket,
  setCorsHeaders,
} from "./cors.js";
import { type Environment, environmentOf } from "./environment.js";
import { forward, isWebSocket } from "./forward.js";
import { createKeyCheck, type KeyCheck } from "./keys.js";
import { countRequest, networkOf } from "./limits.js";
import { log, reasonOf } from "./log.js";
import { HEADERS, HEALTH_PATH, KEYS_PATH, RESERVED_PREFIX } from "./names.js";
import { PROBLEMS, problemResponse, Refusal } from "./problem.js";
import { createRouter, type FindRoute, safePathOf } from "./routing.js";
import { createTokenCheck, type TokenCheck } from "./tokens.js";

const SERVER_ERROR = 500;

/** What is learned of a request on its way, for its log line and its answer. */
interface Visit {
  readonly request: Request;
  readonly requestId: string;
  readonly environment: Environment;
  route?: Route;
  keyId?: string;
}

interface RoutedVisit extends Visit {
  readonly route: Route;
  readonly path: string;
}

interface Parts {
  readonly findRoute: FindRoute;
  readonly keys: KeyCheck;
  readonly tokens: TokenCheck;
}

const isUnder = (path: string, prefix: string) =>
  path === prefix || path.startsWith(`${prefix}/`);

function gatewayAnswer(visit: Visit, path: string, keys: KeyCheck) {
  const { request, environment } = visit;
  if (path === HEALTH_PATH) return Response.json({ status: "ok" });
  if (isUnder(path, KEYS_PATH)) {
    return adminAnswer(request, path, { environment, keys });
  }
  throw new Refusal("route_not_found");
}

function refuseWrongUse(route: Route, request: Request): void {
  if (!route.methods.some((method) => method === request.method)) {
    throw new Refusal("method_not_allowed", {
      allow: route.methods.join(", "),
    });
  }
  if (!isWebSocket(request)) return;
  if (!route.websocket) throw new Refusal("websocket_not_allowed");
  refuseForeignSocket(route, request);
}

async function callerOf(visit: RoutedVisit, parts: Parts) {
  const { request, environment, route } = visit;
  const { access } = route;
  switch (access.kind) {
    case "open":
      return null;
    case "key":
      visit.keyId = await parts.keys.callerOf(request, environment);
      return `key:${visit.keyId}`;
    case "jwt": {
      const subject = await parts.tokens.callerOf(request, access);
      return `token:${encodeURIComponent(subject)}`;
    }
  }
}

async function routeAnswer(visit: RoutedVisit, parts: Parts) {
  const { request, environment, requestId, route, path } = visit;
  if (route.cors !== undefined && isPreflight(request)) {
    return preflightAnswer(route, route.cors, request);
  }
  refuseWrongUse(route, request);
  const clientAddress = request.headers.get("cf-connecting-ip") ?? "unknown";
  const { perAddress, perCaller } = route.limits ?? {};
  await countRequest(
    perAddress,
    `address:${networkOf(clientAddress)}`,
    environment,
  );
  const caller = await callerOf(visit, parts);
  const issuer = route.access.kind === "jwt" ? route.access.issuer : "";
  await countRequest(perCaller, `${caller} ${issuer}`, environment);
  return forward({
    route,
    request,
    requestId,
    clientAddress,
    caller,
    path,
    secret: environment.originSecretOf(route),
  });
}

async function answer(visit: Visit, parts: Parts): Promise<Response> {
  if (visit.environment.problems.length) {
    log("error", "misconfigured", { problems: visit.environment.problems });
    throw new Refusal("gateway_misconfigured");
  }
  const { path, loosePath } = safePathOf(new URL(visit.request.url));
  if (isUnder(path, RESERVED_PREFIX)) {
    return gatewayAnswer(visit, path, parts.keys);
  }
  const route = parts.findRoute(path, loosePath);
  return routeAnswer(Object.assign(visit, { route, path }), parts);
}

function refusalOf(error: unknown, requestId: string): Refusal {
  const refusal =
    error instanceof Refusal
      ? error
      : new Refusal("internal", {}, { cause: error });
  if (PROBLEMS[refusal.code].status >= SERVER_ERROR) {
    log("error", refusal.code, { requestId, reason: reasonOf(refusal) });
  }
  return refusal;
}

function finished(visit: Visit, response: Response): Response {
  const cors = visit.route?.cors;
  if (cors) setCorsHeaders(response.headers, cors, visit.request);
  response.headers.set(HEADERS.requestId, visit.requestId);
  return response;
}

export interface Gateway {
  fetch(request: Request, env: object): Promise<Response>;
}

/** A Worker that serves `config`. Throws when the config is not valid. */
export function createGateway(config: GatewayConfig): Gateway {
  checkConfig(config);
  const parts: Parts = {
    findRoute: createRouter(config.routes),
    keys: createKeyCheck(config.keyCacheSeconds),
    tokens: createTokenCheck(config.routes),
  };

  return {
    async fetch(request, env) {
      const start = Date.now();
      const visit: Visit = {
        request,
        requestId: crypto.randomUUID(),
        environment: environmentOf(config, env),
      };
      let code: string | undefined;
      const response = await answer(visit, parts).catch((error: unknown) => {
        const refusal = refusalOf(error, visit.requestId);
        code = refusal.code;
        return problemResponse(refusal);
      });
      const { method } = request;
      log("info", "request", {
        requestId: visit.requestId,
        route: visit.route?.prefix,
        method: METHODS.find((known) => known === method) ?? "other",
        status: response.status,
        code,
        keyId: visit.keyId,
        durationMs: Date.now() - start,
      });
      return finished(visit, response);
    },
  };
}
