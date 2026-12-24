import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { JwtAccess, Route } from "./config.js";
import { Refusal } from "./problem.js";

const BEARER = /^Bearer +([^\s,]+)$/i;
/** Not empty, and no half of a surrogate pair, which cannot be encoded. */
const SUBJECT = /^[^\p{Surrogate}]+$/u;
const MAX_TOKEN_LENGTH = 8192;
const CLOCK_TOLERANCE_SECONDS = 5;
/** What jose throws when it could not read the key set: not the caller's fault. */
const KEY_SET_FAILURES = [
  errors.JWKSTimeout.code,
  errors.JWKSInvalid.code,
  errors.JWKInvalid.code,
  errors.JOSEError.code,
];

const isTokenFault = (error: unknown) =>
  error instanceof errors.JOSEError && !KEY_SET_FAILURES.includes(error.code);

function refusalOf(cause: unknown): Refusal {
  if (isTokenFault(cause)) {
    return new Refusal("token_invalid", {
      "www-authenticate": 'Bearer error="invalid_token"',
    });
  }
  return new Refusal(
    "token_keys_unavailable",
    { "retry-after": "5" },
    { cause },
  );
}

function tokenOf(request: Request): string {
  const header = request.headers.get("authorization");
  if (header === null) {
    throw new Refusal("token_required", { "www-authenticate": "Bearer" });
  }
  const token = BEARER.exec(header)?.[1];
  if (token === undefined || token.length > MAX_TOKEN_LENGTH) {
    throw refusalOf(new errors.JWTInvalid("not a bearer token"));
  }
  return token;
}

export interface TokenCheck {
  /** The `sub` of the request's token. */
  callerOf(request: Request, access: JwtAccess): Promise<string>;
}

export function createTokenCheck(routes: readonly Route[]): TokenCheck {
  const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
  for (const { access } of routes) {
    if (access.kind !== "jwt" || keySets.has(access.jwksUrl)) continue;
    keySets.set(access.jwksUrl, createRemoteJWKSet(new URL(access.jwksUrl)));
  }

  return {
    async callerOf(request, { jwksUrl, issuer, audience, algorithms }) {
      const token = tokenOf(request);
      const keySet = keySets.get(jwksUrl);
      if (keySet === undefined) throw new Refusal("internal");
      try {
        const { payload } = await jwtVerify(token, keySet, {
          issuer,
          audience,
          algorithms: [...algorithms],
          requiredClaims: ["sub", "exp"],
          clockTolerance: CLOCK_TOLERANCE_SECONDS,
        });
        const { sub } = payload;
        if (typeof sub !== "string" || !SUBJECT.test(sub)) {
          throw new errors.JWTInvalid("sub is not usable");
        }
        return sub;
      } catch (error) {
        throw refusalOf(error);
      }
    },
  };
}
