# edgewicket

One public address for the servers you run, with keys, tokens and rate limits in front of them. It is a [Cloudflare Worker](https://developers.cloudflare.com/workers/) you deploy to your own account, set up by one typed file.

```ts
{
  prefix: "/orders",
  origin: "https://orders.internal.example.com",
  removePrefix: true,
  methods: ["GET", "POST"],
  maxBodyBytes: 1_000_000,
  access: { kind: "key" },
  limits: {
    perAddress: { binding: "ADDRESS_LIMIT", periodSeconds: 60 },
    perCaller: { binding: "CALLER_LIMIT", periodSeconds: 60 },
  },
}
```

Part of Duraton, a family of open source backend modules. It works on its own, in front of any HTTP server.

**Status: alpha.** Anything may change between versions.

The project is provided as is. There is no promised support, response time or roadmap.

## What you get

- **Routes** from a path prefix to an https server, each with its methods and its largest body.
- **Access for each route**: open, an API key, or a token (JWT) checked against the public keys of its issuer.
- **API keys** you create, list and revoke with a command. Only a hash of a key is stored, in your own account.
- **Rate limits** for each caller and each client address. They are [approximate](#limits).
- **Proof for your server** that a request came through the gateway, with every caller's copy of that proof removed.
- **Paths that cannot leave their route.** `..`, encoded slashes, empty segments and similar tricks are refused.
- **WebSockets and streams** pass through.
- **CORS** for each route, errors as [RFC 9457](https://www.rfc-editor.org/rfc/rfc9457) problem details with stable codes, a request id, logs without secrets, and a health path.

## Quickstart

You need [Node.js](https://nodejs.org) 22.12 or later. Nothing here needs a Cloudflare account.

1. In an empty folder, install it, copy the example, and make two local secrets.

   ```sh
   npm init -y
   npm install edgewicket@next wrangler
   cp -R node_modules/edgewicket/examples/start/. .
   printf 'node_modules\n.wrangler\n*.vars\n' > .gitignore
   (umask 077; for name in ORIGIN_SECRET ADMIN_TOKEN; do echo "$name=$(openssl rand -hex 32)"; done > .dev.vars)
   ```

2. Start the example server, and the gateway in front of it.

   ```sh
   . ./.dev.vars
   ORIGIN_SECRET=$ORIGIN_SECRET node origin.mjs &
   npx wrangler dev --port 3460
   ```

3. In a second terminal, in the same folder, call the open route, then the one that needs a key.

   ```sh
   curl http://127.0.0.1:3460/hello
   curl http://127.0.0.1:3460/orders/7
   ```

4. Create a key, and send it.

   ```sh
   . ./.dev.vars
   export EDGEWICKET_URL=http://127.0.0.1:3460 EDGEWICKET_ADMIN_TOKEN=$ADMIN_TOKEN
   npx edgewicket keys create "my app"
   curl http://127.0.0.1:3460/orders/7 -H 'x-gateway-key: <the key>'
   ```

   The server answers with the path it got, `/7`, and the caller the gateway checked, `key:<id>`. Called directly at port 3461, it refuses.

## Deploy

1. Put your routes in `gateway.config.ts`, and a name of your own in `wrangler.jsonc`. For your own domain, which must be on Cloudflare, add it there too:

   ```jsonc
   "workers_dev": false,
   "routes": [{ "pattern": "api.example.com", "custom_domain": true }],
   ```

2. Make the real secrets, sign in, and deploy.

   ```sh
   (umask 077; for name in ORIGIN_SECRET ADMIN_TOKEN; do echo "$name=$(openssl rand -hex 32)"; done > production.vars)
   npx wrangler login
   npx wrangler deploy --secrets-file production.vars
   ```

3. Give `ORIGIN_SECRET` to your servers and make them [check it](docs/origins.md). Until they do, whoever knows their address can go around the gateway.

4. Set `EDGEWICKET_URL` and `EDGEWICKET_ADMIN_TOKEN` to the deployed ones, and create keys. Then move `production.vars` to where you keep secrets, and delete the file.

`npx wrangler deploy --dry-run` shows what would be deployed, without an account. A mistake in the config is reported when the Worker starts, so it stops the deploy.

[examples/duraton-modules](examples/duraton-modules) is a config for rowdoor, pgbucket, pgchannel and agentporch behind one address.

## How access works

| `access` | What the caller sends | What your server learns |
|---|---|---|
| `{ kind: "open" }` | Nothing. Use it for servers that check callers themselves | No caller |
| `{ kind: "key" }` | `x-gateway-key: ewk_...` | `x-gateway-caller: key:<id>` |
| `{ kind: "jwt", ... }` | `authorization: Bearer <token>` | `x-gateway-caller: token:<sub>`, `x-gateway-issuer`, and the token itself |

- **A revoked key stops within 10 seconds, everywhere.** Each running copy of the Worker trusts a checked key for that long. Set `keyCacheSeconds` from 0, which asks the store at each request, to 60. A new key works at once.
- **Revoking does not cut** a WebSocket or a stream that is already open.
- **A token cannot be revoked here.** It works until it expires, so let your issuer give it a short life.
- **If the key store or the issuer's keys cannot be reached,** the request is refused with 503, never let through.
- **Browsers cannot send headers with a WebSocket.** For those, use an open route to a server that checks the caller itself.

[Config](docs/config.md) describes every setting, [Origins](docs/origins.md) what your server gets and must check, and [Errors](docs/errors.md) every code.

## Limits

- **Rate limits are approximate.** They use [Cloudflare's own](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), which counts apart in each Cloudflare location and lets some requests past the number before it catches up. They stop floods and mistakes. Do not bill by them, and do not guard a password with them alone.
- **`Retry-After` is the full period,** 10 or 60 seconds, since Cloudflare does not say how much of it is left.
- **At most 1,000 API keys,** with no expiry and no rights of their own: a key opens every route that takes keys.
- **Keys are kept in one place.** The first check of a key in a while goes there, which takes longer from far away.
- **A flood of made-up keys** costs a look into the key store each, so a route with keys must have a limit for each address.
- **No retries, no cache, no load balancing,** and one server for each route.
- **An origin needs a hostname.** A deployed Worker cannot call an IP address. A server with no public address can be reached with a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/).
- **Cloudflare sees the traffic** in the clear, as with any site behind it.

### Cloudflare's free plan

As its documentation says in December 2026. Check [Workers](https://developers.cloudflare.com/workers/platform/limits/) and [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) before you rely on it.

| | Free plan |
|---|---|
| Requests | 100,000 a day, for all Workers of the account. After that callers get an error page until midnight UTC |
| Processor time | 10 ms for each request. Waiting for your server does not count |
| Key checks | 100,000 a day, and only those not answered from a Worker's memory |
| Largest body | 100 MB |

## Before you rely on it

- Make every origin check `x-gateway-secret`. A Cloudflare Tunnel closes your machine's ports, but the tunnel's hostname is still public, so check it there too.
- **An open route beside a guarded one on the same server protects only by path.** The gateway refuses the [tricks it knows](docs/origins.md#paths), but your server may read a path in its own way. Let the server check its guarded paths too, or put them on a server of their own.
- Cookies and `authorization` go on to your servers. Put only servers you trust behind one address: a page served by one can call the others as the same site.
- If you use a [route](https://developers.cloudflare.com/workers/configuration/routing/routes/) in place of a custom domain, choose "fail closed" for it. Otherwise requests above the daily limit go around the Worker.
- Keep `invocation_logs` off, as in the example. Cloudflare's own line for each request holds the whole address, with what is in its query.
- Leave [Workers Caching](https://developers.cloudflare.com/workers/cache/) off for the gateway. An answer from that cache never reaches the Worker, so nothing is checked or counted. Answers of routes with a key or a token are marked `private`, so that no shared cache keeps them.
- The admin token can create keys. Leave `ADMIN_TOKEN` out of the Worker, and of `secrets.required`, when you use no keys: the calls for keys are then not there.

## When to use something else

| If you want | Look at |
|---|---|
| A gateway on your own machines | [Kong](https://github.com/Kong/kong), [Apache APISIX](https://github.com/apache/apisix), [Traefik](https://github.com/traefik/traefik) or [Caddy](https://github.com/caddyserver/caddy) |
| A sign-in page in front of an internal tool | [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/) |
| Keys with plans, quotas and expiry | [Unkey](https://www.unkey.com) |

edgewicket is for a few servers whose owner wants one address and one place to say who may call, without running another machine.

## Development

You need [Bun](https://bun.sh) 1.4.2 or later and Node.js 22.12 or later, and Docker for one of the tests.

```sh
bun install
bun run lint
bun run typecheck
bun run test          # the gateway in wrangler dev; uses ports 3462 to 3464
bun run test:module   # in front of a real rowdoor and Postgres in Docker; also uses 3465
bun run bundle        # what a deploy would send, without an account
```

## License

[Apache-2.0](LICENSE).
