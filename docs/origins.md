# Origins

What a server behind the gateway gets, and what it must check.

## Check the secret

The gateway sends the Worker's `ORIGIN_SECRET` in `x-gateway-secret`. Refuse a request without it, and compare in constant time. In Node.js:

```js
import { createHash, timingSafeEqual } from "node:crypto";

const digestOf = (text) => createHash("sha256").update(text).digest();
const expected = digestOf(process.env.ORIGIN_SECRET);

const isFromGateway = ({ headers }) =>
  timingSafeEqual(digestOf(headers["x-gateway-secret"] ?? ""), expected);
```

In nginx, in front of a server you cannot change:

```nginx
if ($http_x_gateway_secret != "<the secret>") { return 403; }
```

- The secret is the same in every request. Reach your servers over https, and keep the header out of their logs.
- A server that learns it can pass as the gateway to the others that take it. Give servers you trust less one of their own, with `originSecret`.
- To change it, let the server take both the old and the new one for a while, deploy the gateway with the new one, then drop the old one.

## Headers your server gets

| Header | Value |
|---|---|
| `x-gateway-secret` | The secret |
| `x-gateway-caller` | `key:<id>`, or `token:<sub>` with the `sub` percent-encoded. Not there on an open route |
| `x-gateway-issuer` | On a route with a token, who issued it. Two issuers can have the same `sub`, so read both |
| `x-gateway-client-ip` | The caller's address, from Cloudflare |
| `x-forwarded-for` | The same address, and no other |
| `x-forwarded-host`, `x-forwarded-proto` | The public host, and `https` |
| `x-request-id` | The id of the request, also in the answer and in the log |

Trust them only after the secret. `x-forwarded-for` can get more addresses added on the way to your server; `x-gateway-client-ip` does not.

## What is removed

From a request:

- every `x-gateway-*` header, so also the caller's API key
- `x-forwarded-*`, `forwarded`, `x-real-ip`, `true-client-ip` and others that claim an address
- `x-remote-*` and `remote-user`, which claim a user
- `x-original-*`, `x-rewrite-url`, `x-http-method-override` and others that claim another path or method
- `cf-*`, `proxy-*`, and the headers meant for one connection only (RFC 9110, section 7.6.1)

Every sign that is not a letter or a digit counts as `-` here, since some servers read `x_gateway_secret` as `x-gateway-secret`. From an answer, `x-gateway-*` and the headers for one connection are removed. The `cache-control` of an answer that took a key or a token becomes `private`.

`authorization` and cookies stay, so your server can check a token itself. Cloudflare may add `cf-*` headers of its own to the request it sends.

## Paths

A path is forwarded in one form: needless escapes are undone, so `/%61` becomes `/a`. Refused with `path_not_allowed` are an encoded slash or backslash, also when encoded twice, a dot segment, an empty segment, a control character, and a broken escape. So is a segment that some servers drop: one that is only spaces or dots, or that begins with `;`.

A path that a lenient server would read as another route's is refused too. Where `/files/private` is a route of its own, these are `/files/Private`, `/files/private;x`, `/files/private%20` and `/files/private%3F`. When that route is guarded by a key or a token of its own, so is `/files/private.json`, since some frameworks serve it as `/files/private`. Put a file with such a name elsewhere, or give it a route of its own.

An object name with a slash in it must be sent with the slash itself, not `%2F`.

The query is forwarded as it came.

### What this does not cover

An open route beside a guarded one on the same server protects only by path: the gateway has to read a path as your server does. It does not know:

- Unicode look-alikes, if your server turns a full-width `ａ` into `a`
- the stream names of Windows file systems, such as `/private::$INDEX_ALLOCATION`
- your server's own aliases and rewrites

So let the server check its guarded paths itself, with `x-gateway-caller`, or put what is guarded on a server with no open route.

## Bodies and streams

Bodies are passed on as they arrive, not kept. A `GET` or `HEAD` with a body is refused. A body that turns out too large, or that breaks off, ends the request to your server without a proper end, so your server can tell that a part is missing.

There is one exception. When your server begins its answer before it has read the whole body, and the caller sent no `content-length`, Cloudflare's runtime ends a broken body as if it were whole. No more than `maxBodyBytes` arrives, but the end can be missing without a sign. Read the body first, then answer; or have the caller send a checksum.
