import type { Cors, GatewayConfig, Route } from "edgewicket";

const MEGABYTE = 1024 * 1024;

const limits: Route["limits"] = {
  perAddress: { binding: "ADDRESS_LIMIT", periodSeconds: 60 },
};
const cors: Cors = { origins: ["https://app.example.com"] };

/**
 * These servers check their own keys and user tokens, so most routes are open
 * here; agentporch's asks for a token at the gateway as well. None of them
 * reads `x-gateway-secret`: let the proxy in front of each check it.
 */
export default {
  routes: [
    {
      prefix: "/rest/v1",
      origin: "https://rowdoor.example.com",
      originSecret: "ROWDOOR_SECRET",
      methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      maxBodyBytes: MEGABYTE,
      access: { kind: "open" },
      limits,
    },
    {
      prefix: "/storage/v1",
      origin: "https://pgbucket.example.com",
      originSecret: "PGBUCKET_SECRET",
      methods: ["GET", "HEAD", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      maxBodyBytes: 100 * MEGABYTE,
      access: { kind: "open" },
      limits,
    },
    {
      prefix: "/realtime/v1",
      origin: "https://pgchannel.example.com",
      originSecret: "PGCHANNEL_SECRET",
      methods: ["GET", "POST", "OPTIONS"],
      maxBodyBytes: MEGABYTE,
      access: { kind: "open" },
      limits,
      websocket: true,
    },
    {
      prefix: "/agents",
      origin: "https://agentporch.example.com",
      originSecret: "AGENTPORCH_SECRET",
      removePrefix: true,
      methods: ["GET", "POST", "DELETE"],
      maxBodyBytes: MEGABYTE,
      access: {
        kind: "jwt",
        jwksUrl: "https://auth.example.com/auth/v1/jwks.json",
        issuer: "https://auth.example.com/auth/v1",
        audience: "authenticated",
        algorithms: ["ES256"],
      },
      limits: {
        ...limits,
        perCaller: { binding: "CALLER_LIMIT", periodSeconds: 60 },
      },
      cors,
    },
  ],
} satisfies GatewayConfig;
