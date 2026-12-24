# Config

The gateway is `createGateway(config)`. It throws when the config is not valid, with everything that is wrong, so a mistake stops the deploy. A name it does not know is a mistake too.

| Setting | Meaning |
|---|---|
| `routes` | The routes, at least one. The longest prefix that matches wins, in any order |
| `keyCacheSeconds` | How long a checked key is trusted before it is looked up again, so the longest a revoked key still works. 0 to 60, default 10 |

## A route

| Setting | Default | Meaning |
|---|---|---|
| `prefix` | required | A path such as `/rest`. It matches itself and what is below it, not `/restore`. `/` matches everything. `/_gateway` belongs to the gateway |
| `origin` | required | The server, such as `https://rest.internal.example.com`, with no path and no dot at the end of its name. `http` only for this machine |
| `removePrefix` | `false` | Whether the server gets the path without the prefix. The address of a redirect to the server itself is put back in the public form. Refused when another route guards the same server with a key or a token of its own, since this route would reach past it |
| `methods` | required | Some of `GET`, `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`. Another one is refused with 405 |
| `maxBodyBytes` | required | The largest body. Also counted when the caller does not say how long it is. `0` for none |
| `access` | required | See below |
| `limits.perAddress` | none | Counted for each client address, before its key or token is checked. An IPv6 network of 64 bits counts as one address. Needed on a route with keys |
| `limits.perCaller` | none | Counted for each key, or each `sub` of a token. Not on an open route |
| `cors` | none | See below. Left out, the server answers CORS itself |
| `websocket` | `false` | Whether WebSocket connections pass |
| `originSecret` | `ORIGIN_SECRET` | The name of the secret this server gets, so that servers need not share one. Add it to `secrets.required` too |
| `originTimeoutSeconds` | `30` | How long the server may take to begin its answer, 1 to 600. How long the rest takes is not limited |

Access belongs to the route, not to the server. If one route asks for a key and removes its prefix, and an open route forwards `/hello` to the same server, then `/hello` of that server is open, also where the first route reaches it. An open route with the prefix `/` opens everything on its server that no longer prefix takes. Give a server that must be guarded as a whole no open route.

## `access`

`{ kind: "open" }`, `{ kind: "key" }`, or a token:

| Setting | Meaning |
|---|---|
| `kind` | `"jwt"` |
| `jwksUrl` | Where the issuer publishes its public keys |
| `issuer` | What `iss` must be |
| `audience` | What `aud` must be, or hold |
| `algorithms` | Some of `ES256`, `ES384`, `ES512`, `Ed25519`, `EdDSA`, `PS256`, `PS384`, `PS512`, `RS256`, `RS384`, `RS512`. A shared secret (`HS256`) is not possible |

A token must have `sub` and `exp`. Clocks may differ by 5 seconds. The issuer's keys are kept for up to 10 minutes; a token with an unknown key id makes the gateway read them again, at most every 30 seconds.

A key opens any route with `{ kind: "key" }`. It needs the `KEY_STORE` binding and the export of `KeyStore`, as in [examples/start](../examples/start).

## A limit

| Setting | Meaning |
|---|---|
| `binding` | The name of a `ratelimits` binding in `wrangler.jsonc`, where the number of requests is set |
| `periodSeconds` | The `period` of that binding, `10` or `60`. It becomes the `Retry-After` of a refusal |

Routes that name the same binding share one count. A `namespace_id` is shared by all Workers of an account, so choose numbers no other Worker uses.

## `cors`

| Setting | Default | Meaning |
|---|---|---|
| `origins` | required | Origins such as `https://app.example.com`, or `"*"` for any |
| `allowHeaders` | none | Request headers a page may send besides `content-type` and the one its access needs |
| `exposeHeaders` | none | Answer headers a page may read besides `x-request-id` and `retry-after` |
| `credentials` | `false` | Whether a page may send cookies. Not possible with `"*"` |

The gateway then answers preflights and replaces what the server says about CORS. A WebSocket from a page of another origin is refused. Without `cors`, let the server check the `Origin` of a WebSocket, and add `OPTIONS` to `methods` if it answers preflights.

## Secrets and bindings

| Name | Kind | Needed |
|---|---|---|
| `ORIGIN_SECRET` | Secret of 32 or more printable characters | Always, unless every route names its own |
| `ADMIN_TOKEN` | Secret of 32 or more printable characters, not one a server gets | To create, list and revoke keys. Without it those calls answer 404 |
| `KEY_STORE` | Durable Object of the class `KeyStore` | When a route takes keys |

If one is missing, every request is answered with 503 and the log names it.

## The gateway's own paths

| Call | What it does |
|---|---|
| `GET /_gateway/health` | `{"status":"ok"}`. Open to all. It does not ask your servers |
| `GET /_gateway/keys` | The keys: `id`, `name` and `created_at` |
| `POST /_gateway/keys` | Stores a key: `{"name":"...","hash":"<SHA-256 of the key, in hex>"}` |
| `DELETE /_gateway/keys/<id>` | Revokes a key |

The last three need `authorization: Bearer <ADMIN_TOKEN>`. The `edgewicket` command makes these calls. It makes the key on your machine and sends only its hash.

## Logs

One JSON line for each request: `requestId`, `route`, `method`, `status`, `code` of a refusal, `keyId` and `durationMs`. It has no path, query, header, address or token. A failure on the gateway's side adds a line with its reason.
