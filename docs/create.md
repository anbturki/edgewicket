# Create a gateway

`edgewicket create` makes the project of a gateway: a folder with your routes, the Worker, its settings and its secrets. You run it on your machine and deploy it to your own Cloudflare account. The command itself deploys nothing.

```sh
npx edgewicket@next create
```

You need Node.js 22.19 or later, which wrangler asks for. `bunx edgewicket@next create` works too; the project is then installed with npm all the same.

1. It asks for the folder, which must be new or empty.
2. It asks [wrangler](https://developers.cloudflare.com/workers/wrangler/commands/general/#whoami) whether you are signed in to Cloudflare. Not being signed in is fine until you deploy. If Cloudflare refuses the token in your environment, it stops before it writes anything.
3. It asks for the name of the Worker, your backends, who may call each, and the rate limits.
4. It writes the project, installs it, checks that it can be deployed, and prints the command that starts it.

## Without questions

Give the backends as flags, and nothing is asked:

```sh
npx edgewicket@next create my-gateway \
  --open /hello=https://hello.example.com \
  --key /orders=https://orders.example.com --remove-prefix /orders \
  --token /api=https://api.example.com \
  --jwks-url https://issuer.example.com/.well-known/jwks.json \
  --issuer https://issuer.example.com --audience my-api
```

| Flag | Default | Meaning |
|---|---|---|
| `--open <path>=<server>` | | A backend open to everyone |
| `--key <path>=<server>` | | A backend for callers with an API key |
| `--token <path>=<server>` | | A backend for callers with a token. Needs the next three |
| `--jwks-url`, `--issuer`, `--audience` | | As in [`access`](config.md#access), for every `--token` |
| `--algorithms` | `RS256` | With commas between them |
| `--remove-prefix <path>` | | The backend of this path gets the path without it |
| `--address-limit` | `300` | Requests in a period from one client address |
| `--caller-limit` | `100` | Requests in a period from one key, or one user of a token |
| `--limit-period` | `60` | `10` or `60` seconds |
| `--name` | the folder's name | The name of the Worker. A deploy replaces a Worker of the same name in your account |
| `--no-sign-in-check` | | Does not ask about the sign-in, for a machine without a network |
| `--no-install` | | Writes the files only |

`--open`, `--key`, `--token` and `--remove-prefix` can be given more than once.

## What it makes

| File | What it is |
|---|---|
| `gateway.config.ts` | Your [routes](config.md). Each takes every method but `OPTIONS`, and bodies up to 1 MB, until you change it |
| `wrangler.jsonc` | The Worker's name, bindings, and the number of requests of each limit |
| `worker.ts` | The Worker |
| `.dev.vars` | Secrets for your machine |
| `production.vars` | Other secrets, for the deploy |

Git ignores both files with secrets, and only you can read them. Your servers must [check `ORIGIN_SECRET`](origins.md).

## Create keys

With the gateway running, in the project:

```sh
. ./.dev.vars
export EDGEWICKET_URL=http://127.0.0.1:3460 EDGEWICKET_ADMIN_TOKEN=$ADMIN_TOKEN
npx edgewicket keys create "my app"
```

## Deploy

A deployed Worker cannot reach `127.0.0.1`: put the public https address of each server in `gateway.config.ts` first.

```sh
npx wrangler login
npm run deploy
```

Without a browser, set `CLOUDFLARE_API_TOKEN` in place of `wrangler login`. The [README](../README.md#deploy) has the rest: your own domain, and what to do with the secrets.
