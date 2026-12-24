# Errors

An answer of the gateway itself is `application/problem+json` ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)). Act on `code`; the words may change.

```json
{
  "type": "about:blank",
  "status": 401,
  "title": "API key not valid",
  "detail": "The API key is unknown or was revoked.",
  "code": "key_invalid"
}
```

An error of your server passes unchanged. Every answer has `x-request-id`.

| Status | `code` | Meaning |
|---|---|---|
| 400 | `path_not_allowed` | The path has an encoded slash, a dot segment, an empty segment or another form that servers read in different ways. |
| 400 | `body_invalid` | The body of this request is not what this call takes. |
| 400 | `body_broken` | The body of this request ended before it was complete. |
| 401 | `key_required` | This route needs an API key in the x-gateway-key header. |
| 401 | `key_invalid` | The API key is unknown or was revoked. |
| 401 | `token_required` | This route needs a token: send `Authorization: Bearer <token>`. |
| 401 | `token_invalid` | The token is expired, or not one this route accepts. |
| 401 | `admin_token_invalid` | This call needs the gateway's admin token. |
| 403 | `cors_origin_not_allowed` | This route does not serve web pages from this origin. |
| 403 | `websocket_not_allowed` | This route does not take WebSocket connections. |
| 404 | `route_not_found` | Nothing is served at this path. |
| 404 | `key_not_found` | There is no key with this id. |
| 405 | `method_not_allowed` | This route does not take this method. |
| 409 | `key_exists` | This key is stored already. |
| 409 | `too_many_keys` | Revoke a key before you create another one. |
| 413 | `body_too_large` | The body of this request is larger than this route takes. |
| 429 | `too_many_requests` | Wait for the time in Retry-After, then try again. |
| 500 | `internal` | Something went wrong in the gateway. |
| 502 | `origin_unreachable` | The server behind this route could not be reached. |
| 503 | `gateway_misconfigured` | A setting of the gateway is missing. Its log names it. |
| 503 | `key_store_unavailable` | The API key could not be checked. Try again shortly. |
| 503 | `token_keys_unavailable` | The token could not be checked. Try again shortly. |
| 504 | `origin_timeout` | The server behind this route did not answer in time. |

`too_many_requests` has `Retry-After` in seconds. So do `key_store_unavailable` and `token_keys_unavailable`. `method_not_allowed` has `Allow`.
