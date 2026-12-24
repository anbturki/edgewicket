import { afterAll, beforeAll, expect, test } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { checkConfig } from "../src/check-config.ts";
import type { Route } from "../src/config.ts";
import { type Echo, startOrigin } from "./origin.ts";
import { brokenUpload, rawRequest, startRawOrigin } from "./raw-request.ts";
import { startWrangler } from "./wrangler-dev.ts";

const ORIGIN_SECRET = `origin-${crypto.randomUUID()}`;
const ADMIN_TOKEN = `admin-${crypto.randomUUID()}`;
const KEY_CACHE_MS = 1000;

const signer = await generateKeyPair("ES256");
const stranger = await generateKeyPair("ES256");
let origin: ReturnType<typeof startOrigin>;
let rawOrigin: ReturnType<typeof startRawOrigin>;
let gateway: Awaited<ReturnType<typeof startWrangler>>;

beforeAll(async () => {
  const jwk = await exportJWK(signer.publicKey);
  origin = startOrigin({ keys: [{ ...jwk, kid: "one", alg: "ES256" }] });
  rawOrigin = startRawOrigin();
  gateway = await startWrangler("test/worker/wrangler.jsonc", {
    ORIGIN_SECRET,
    ADMIN_TOKEN,
  });
}, 90_000);

afterAll(async () => {
  await gateway?.stop();
  await origin?.stop(true);
  rawOrigin?.stop();
});

const get = (path: string, headers: Record<string, string> = {}) =>
  fetch(`${gateway.url}${path}`, { headers, redirect: "manual" });

async function echoOf(response: Response): Promise<Echo> {
  expect(response.status).toBe(200);
  return JSON.parse(await response.text());
}

async function expectProblem(response: Response, status: number, code: string) {
  expect(response.headers.get("content-type")).toBe("application/problem+json");
  expect(await response.json()).toMatchObject({ status, code });
  expect(response.status).toBe(status);
}

async function cli(args: string[], token = ADMIN_TOKEN) {
  const command = Bun.spawn(["node", "dist/cli.js", ...args], {
    env: {
      PATH: process.env.PATH,
      EDGEWICKET_URL: gateway.url,
      EDGEWICKET_ADMIN_TOKEN: token,
    },
    stderr: "pipe",
  });
  const out = await new Response(command.stdout).text();
  const error = await new Response(command.stderr).text();
  return { out, error, exitCode: await command.exited };
}

async function newKey(name: string) {
  const { out } = await cli(["keys", "create", name]);
  const id = /^id +(\S+)$/m.exec(out)?.[1] ?? "";
  const key = /^key +(\S+)$/m.exec(out)?.[1] ?? "";
  return { id, key };
}

interface TokenParts {
  readonly key?: CryptoKey;
  readonly issuer?: string;
  readonly audience?: string;
  readonly expires?: string;
}

const tokenWith = ({
  key = signer.privateKey,
  issuer = "https://issuer.example",
  audience = "app",
  expires = "5m",
}: TokenParts = {}) =>
  new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: "one" })
    .setSubject("ada lovelace")
    .setIssuer(issuer)
    .setAudience(audience)
    .setExpirationTime(expires)
    .sign(key);

test("a key works at once, and stops within the cache time once revoked", async () => {
  const { id, key } = await newKey("till");
  const echo = await echoOf(
    await get("/key/orders?page=2", { "x-gateway-key": key }),
  );
  expect(echo.path).toBe("/orders?page=2");
  expect(echo.headers["x-gateway-caller"]).toBe(`key:${id}`);
  expect(echo.headers["x-gateway-key"]).toBeUndefined();
  const answer = await get("/key/a", { "x-gateway-key": key });
  expect(answer.headers.get("cache-control")).toBe("private, max-age=60");

  await expectProblem(await get("/key/orders"), 401, "key_required");
  const wrong = `${key.slice(0, -4)}0000`;
  await expectProblem(
    await get("/key/orders", { "x-gateway-key": wrong }),
    401,
    "key_invalid",
  );

  expect((await cli(["keys", "list"])).out).toContain(`${id}  `);
  expect((await cli(["keys", "revoke", id])).exitCode).toBe(0);
  await Bun.sleep(KEY_CACHE_MS + 100);
  await expectProblem(
    await get("/key/orders", { "x-gateway-key": key }),
    401,
    "key_invalid",
  );
  expect((await cli(["keys", "list"])).out).not.toContain(id);
  expect(gateway.output()).not.toContain(key);
});

test("keys are managed with the admin token only", async () => {
  const { error, exitCode } = await cli(["keys", "list"], `${ADMIN_TOKEN}x`);
  expect(exitCode).toBe(1);
  expect(error).toContain("admin token");
  await expectProblem(await get("/_gateway/keys"), 401, "admin_token_invalid");
});

test("a token passes only with the right signer, issuer, audience and time", async () => {
  const withToken = (token: string) =>
    get("/jwt/me", { authorization: `Bearer ${token}` });
  const good = await tokenWith();
  const echo = await echoOf(await withToken(good));
  expect(echo.headers["x-gateway-caller"]).toBe("token:ada%20lovelace");
  expect(echo.headers["x-gateway-issuer"]).toBe("https://issuer.example");
  expect(echo.headers.authorization).toBe(`Bearer ${good}`);

  const [, claims] = good.split(".");
  const unsigned = `${btoa('{"alg":"none"}').replace(/=+$/, "")}.${claims}.`;
  const publicJwk = JSON.stringify(await exportJWK(signer.publicKey));
  const bad = [
    await tokenWith({ key: stranger.privateKey }),
    await tokenWith({ issuer: "https://other.example" }),
    await tokenWith({ audience: "other" }),
    await tokenWith({ expires: "-1m" }),
    await new SignJWT({ sub: "ada", iss: "https://issuer.example", aud: "app" })
      .setProtectedHeader({ alg: "HS256", kid: "one" })
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(publicJwk)),
    unsigned,
    "nonsense",
  ];
  for (const token of bad) {
    await expectProblem(await withToken(token), 401, "token_invalid");
  }
  await expectProblem(await get("/jwt/me"), 401, "token_required");
});

test("limits count each key and each address, and say when to come back", async () => {
  const [one, two] = [await newKey("one"), await newKey("two")];
  const statusesOf = async (path: string, headers: Record<string, string>) => {
    const answers: Response[] = [];
    for (let count = 0; count < 12; count++) {
      answers.push(await get(path, headers));
    }
    return answers;
  };
  const byKey = await statusesOf("/key/a", { "x-gateway-key": one.key });
  expect(byKey[0]?.status).toBe(200);
  const refused = byKey.at(-1);
  expect(refused?.headers.get("retry-after")).toBe("60");
  if (refused) await expectProblem(refused, 429, "too_many_requests");
  expect((await get("/key/a", { "x-gateway-key": two.key })).status).toBe(200);

  const byAddress = await statusesOf("/limited/a", {});
  expect(byAddress[0]?.status).toBe(200);
  expect(byAddress.at(-1)?.status).toBe(429);
  expect(byAddress.at(-1)?.headers.get("retry-after")).toBe("10");
});

test("what a caller claims about itself never reaches the origin", async () => {
  const forged = [
    "X-Gateway-Secret: forged",
    "X_Gateway_Secret: forged",
    "X-Gateway-Caller: key:forged",
    "x_gateway_caller: key:forged",
    "x!gateway!caller: key:forged",
    "X-Gateway-Issuer: forged",
    "X-Gateway-Client-Ip: 9.9.9.9",
    "X-Forwarded-For: 9.9.9.9",
    "X-Forwarded-Host: forged.example",
    "Forwarded: for=9.9.9.9",
    "X-Real-IP: 9.9.9.9",
    "True-Client-IP: 9.9.9.9",
    "X-Original-URL: /open/admin",
    "X-Rewrite-Url: /open/admin",
    "X-HTTP-Method-Override: DELETE",
    "X-Request-Id: forged",
    "Cookie: kept=1",
  ];
  const { status, body } = await rawRequest("GET /open/a HTTP/1.1", forged);
  expect(status).toBe(200);
  const { headers } = JSON.parse(
    body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1),
  );
  expect(headers).toMatchObject({
    "x-gateway-secret": ORIGIN_SECRET,
    "x-forwarded-host": "gateway.test",
    cookie: "kept=1",
  });
  expect(headers["x-gateway-client-ip"]).toBe(headers["x-forwarded-for"]);
  expect(JSON.stringify(headers)).not.toMatch(
    /forged|9\.9\.9\.9|\/admin|DELETE/,
  );
});

test("the origin's secret does not come back to the caller", async () => {
  const response = await get("/open/a");
  expect(response.headers.get("x-gateway-secret")).toBeNull();
  expect(response.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
});

test("no form of a path reaches another route's servers unchecked", async () => {
  const statusOf = async (path: string) =>
    (await rawRequest(`GET ${path} HTTP/1.1`)).status;
  const needsKey = [
    "/open/admin",
    "/open/admin/x",
    "/open/%61dmin",
    "/open/x/../admin",
    "/open/x/%2e%2E/admin",
    "/open/x\\..\\admin",
  ];
  for (const path of needsKey)
    expect([path, await statusOf(path)]).toEqual([path, 401]);
  const refused = [
    "/open/..%2fadmin",
    "/open/x%2F..%2Fadmin",
    "/open/%252e%252e/admin",
    "/open/%252e%252e/admin/%25ff",
    "/open/%2561dmin/%25",
    "/open/admin%3Fx",
    "/open/admin%23x",
    "/open/..%3Fx/admin",
    "/open/x%255cadmin",
    "/open/%5cadmin",
    "/open//admin",
    "//open/admin",
    "/open/ADMIN",
    "/open/admin;x=1",
    "/open/admin%20",
    "/open/%20admin",
    "/open/admin.json",
    "/open/ADMIN.v1.json/x",
    "/open/..;/admin",
    "/open/;/admin",
    "/open/;x=1/admin",
    "/open/%3B/admin",
    "/open/%3F/admin",
    "/open/.%20/admin",
    "/open/%20/admin",
    "/open/.../admin",
    "/open/a%00",
    "/open/%zz",
  ];
  for (const path of refused)
    expect([path, await statusOf(path)]).toEqual([path, 400]);
  expect(await statusOf("/opened")).toBe(404);
  expect(await statusOf("/")).toBe(404);
  for (const kept of ["/open/caf%C3%A9%20100%25/", "/open/file.json"])
    expect((await echoOf(await get(kept))).path).toBe(kept);
});

test("methods and bodies outside the route's limits are refused", async () => {
  const post = (body: string) =>
    fetch(`${gateway.url}/open/a`, { method: "POST", body });
  expect((await echoOf(await post("x".repeat(1000)))).body).toHaveLength(1000);
  await expectProblem(await post("x".repeat(1001)), 413, "body_too_large");
  const chunked = await rawRequest(
    "POST /open/a HTTP/1.1",
    ["Transfer-Encoding: chunked"],
    `7d0\r\n${"x".repeat(2000)}\r\n0\r\n\r\n`,
  );
  expect(chunked.status).toBe(413);
  const removal = await fetch(`${gateway.url}/open/a`, { method: "DELETE" });
  expect(removal.headers.get("allow")).toBe("GET, POST");
  await expectProblem(removal, 405, "method_not_allowed");
});

test("a body that breaks off or grows too large never looks complete to the origin", async () => {
  const end = "\r\n0\r\n\r\n";
  const upload = (chunks: string) =>
    rawRequest("POST /raw/a HTTP/1.1", ["Transfer-Encoding: chunked"], chunks);
  expect((await upload(`5\r\nwhole${end}`)).status).toBe(200);
  expect(rawOrigin.take()).toEndWith(`whole${end}`);

  await brokenUpload("/raw/a", "half");
  const broken = rawOrigin.take();
  expect(broken).toContain("half");
  expect(broken).not.toEndWith(end);

  const large = `1f4\r\n${"x".repeat(500)}\r\n`.repeat(3);
  expect((await upload(`${large}0\r\n\r\n`)).status).toBe(413);
  expect(rawOrigin.take()).not.toEndWith(end);
});

test("a body that grows too large after the origin began to answer is cut off", async () => {
  const large = `1f4\r\n${"x".repeat(500)}\r\n`.repeat(3);
  await rawRequest(
    "POST /raw/early HTTP/1.1",
    ["Transfer-Encoding: chunked"],
    large,
  );
  const arrived = rawOrigin.take().match(/x{500}/g) ?? [];
  expect(arrived.length).toBeLessThanOrEqual(2);
});

test("a config that would open what another route guards does not start", () => {
  const route = {
    origin: "https://app.example",
    methods: ["GET"],
    maxBodyBytes: 0,
  } as const;
  const perAddress = { binding: "LIMIT", periodSeconds: 60 } as const;
  const admin: Route = {
    ...route,
    prefix: "/admin",
    access: { kind: "key" },
    limits: { perAddress },
  };
  const open: Route = { ...route, prefix: "/open", access: { kind: "open" } };
  const errorOf = (...routes: Route[]) => {
    try {
      checkConfig({ routes });
    } catch (error) {
      return String(error);
    }
  };
  expect(errorOf(admin, open)).toBeUndefined();
  expect(errorOf(admin, { ...open, removePrefix: true })).toContain("/admin");
  expect(errorOf({ ...open, originSecret: "ADMIN_TOKEN" })).toContain(
    "ADMIN_TOKEN",
  );
  const dotted = { ...open, origin: "https://app.example." };
  expect(errorOf(admin, dotted)).toContain("origin must be");
  const misspelt = { ...open, limit: { perAddress } };
  expect(errorOf(misspelt)).toContain("limit is not a setting");
});

test("a WebSocket passes, on the routes that take one", async () => {
  const socket = new WebSocket(
    `${gateway.url.replace("http", "ws")}/open/socket`,
    ["chat"],
  );
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  socket.onopen = () => socket.send("hello");
  socket.onmessage = ({ data }) => resolve(data);
  socket.onerror = () => reject(new Error("the socket failed"));
  expect(await promise).toBe("echo hello");
  expect(socket.protocol).toBe("chat");
  socket.close();

  const upgrade = [
    "Upgrade: websocket",
    "Sec-WebSocket-Version: 13",
    `Sec-WebSocket-Key: ${btoa("sixteen bytes ok")}`,
  ];
  const open = (path: string, headers: string[] = []) =>
    fetch(`${gateway.url}${path}`, {
      headers: Object.fromEntries(
        ["Connection: Upgrade", ...upgrade, ...headers].map((line) => {
          const at = line.indexOf(": ");
          return [line.slice(0, at), line.slice(at + 2)];
        }),
      ),
    });
  expect((await open("/slow/socket")).status).toBe(403);
  expect((await open("/key/socket")).status).toBe(401);
  expect(
    (await open("/web/socket", ["Origin: https://evil.example"])).status,
  ).toBe(403);
});

test("an answer streams through before it is complete", async () => {
  const response = await get("/open/stream");
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  for await (const chunk of response.body ?? [])
    chunks.push(decoder.decode(chunk));
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.join("")).toBe("data: first\n\ndata: second\n\n");
  expect(await (await get("/open/gzip")).text()).toBe("squeezed");
});

test("a redirect to the origin's own address becomes one through the gateway", async () => {
  const response = await get("/open/moved");
  expect(response.headers.get("location")).toBe(`${gateway.url}/there?a=1`);
});

test("CORS follows the route and not the origin", async () => {
  const preflight = (origin: string) =>
    fetch(`${gateway.url}/web/a`, {
      method: "OPTIONS",
      headers: { origin, "access-control-request-method": "POST" },
    });
  const allowed = await preflight("https://app.example");
  expect(allowed.status).toBe(204);
  expect(allowed.headers.get("access-control-allow-origin")).toBe(
    "https://app.example",
  );
  expect(allowed.headers.get("access-control-allow-methods")).toBe("GET, POST");
  const refused = await preflight("https://evil.example");
  expect(refused.headers.get("access-control-allow-origin")).toBeNull();
  await expectProblem(refused, 403, "cors_origin_not_allowed");
  const read = await get("/web/a", { origin: "https://evil.example" });
  expect(read.headers.get("access-control-allow-origin")).toBeNull();
});

test("an origin that is late or down is named as such", async () => {
  await expectProblem(await get("/slow/a"), 504, "origin_timeout");
  await expectProblem(await get("/down/a"), 502, "origin_unreachable");
});
