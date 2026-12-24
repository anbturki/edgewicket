import { limitedBodyOf } from "./body.js";
import type { Route } from "./config.js";
import { answerHeadersOf, keepPrivate, requestHeadersOf } from "./headers.js";
import { HEADERS } from "./names.js";
import { type ProblemCode, Refusal } from "./problem.js";
import { originUrlOf, publicLocationOf } from "./routing.js";

const DEFAULT_TIMEOUT_SECONDS = 30;
const SWITCHING_PROTOCOLS = 101;

export interface Forwarded {
  readonly route: Route;
  readonly request: Request;
  readonly path: string;
  readonly requestId: string;
  readonly clientAddress: string;
  /** `key:<id>` or `token:<sub>`, `null` on an open route. */
  readonly caller: string | null;
  readonly secret: string;
}

export const isWebSocket = ({ headers }: Request): boolean =>
  headers.get("upgrade")?.toLowerCase() === "websocket";

function originHeadersOf(call: Forwarded, publicUrl: URL): Headers {
  const headers = requestHeadersOf(call.request.headers);
  headers.set("x-forwarded-for", call.clientAddress);
  headers.set("x-forwarded-host", publicUrl.host);
  headers.set("x-forwarded-proto", publicUrl.protocol.slice(0, -1));
  headers.set(HEADERS.requestId, call.requestId);
  headers.set(HEADERS.clientIp, call.clientAddress);
  headers.set(HEADERS.secret, call.secret);
  if (call.caller !== null) headers.set(HEADERS.caller, call.caller);
  const { access } = call.route;
  if (access.kind === "jwt") headers.set(HEADERS.issuer, access.issuer);
  if (isWebSocket(call.request)) headers.set("upgrade", "websocket");
  return headers;
}

/** The origin's answer, once it begins. How long the rest of it takes is not limited. */
async function originAnswer(
  call: Forwarded,
  originUrl: URL,
  publicUrl: URL,
): Promise<Response> {
  const { request, route } = call;
  const stop = new AbortController();
  const giveUp = (code: ProblemCode) => () => stop.abort(new Refusal(code));
  const body = limitedBodyOf(request, route.maxBodyBytes, {
    onTooLarge: giveUp("body_too_large"),
    onBroken: giveUp("body_broken"),
  });
  const seconds = route.originTimeoutSeconds ?? DEFAULT_TIMEOUT_SECONDS;
  const timer = setTimeout(giveUp("origin_timeout"), seconds * 1000);
  try {
    return await fetch(originUrl, {
      method: request.method,
      headers: originHeadersOf(call, publicUrl),
      body,
      redirect: "manual",
      cache: "no-store",
      signal: stop.signal,
    });
  } catch (cause) {
    if (stop.signal.reason instanceof Refusal) throw stop.signal.reason;
    throw new Refusal("origin_unreachable", {}, { cause });
  } finally {
    clearTimeout(timer);
  }
}

export async function forward(call: Forwarded): Promise<Response> {
  const { request, route } = call;
  const publicUrl = new URL(request.url);
  const originUrl = originUrlOf(route, call.path, publicUrl.search);
  const answer = await originAnswer(call, originUrl, publicUrl);
  const headers = answerHeadersOf(answer.headers);
  if (route.access.kind !== "open") keepPrivate(headers);
  if (answer.webSocket) {
    return new Response(null, {
      status: SWITCHING_PROTOCOLS,
      webSocket: answer.webSocket,
      headers,
    });
  }
  const location = headers.get("location");
  if (location !== null) {
    const urls = { originUrl, publicUrl };
    headers.set("location", publicLocationOf(route, location, urls));
  }
  return new Response(answer.body, {
    status: answer.status,
    statusText: answer.statusText,
    headers,
  });
}
