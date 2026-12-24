import type { GatewayConfig, Route } from "../../src/index.ts";
import { ORIGIN_PORT, RAW_ORIGIN_PORT } from "../ports.ts";

const base = {
  origin: `http://127.0.0.1:${ORIGIN_PORT}`,
  methods: ["GET", "POST"],
  maxBodyBytes: 1000,
  access: { kind: "open" },
} as const satisfies Omit<Route, "prefix">;

const perAddress = { binding: "WIDE_LIMIT", periodSeconds: 60 } as const;

export default {
  keyCacheSeconds: 1,
  routes: [
    { ...base, prefix: "/open", websocket: true },
    {
      ...base,
      prefix: "/open/admin",
      access: { kind: "key" },
      limits: { perAddress },
    },
    {
      ...base,
      prefix: "/key",
      removePrefix: true,
      access: { kind: "key" },
      websocket: true,
      limits: {
        perAddress,
        perCaller: { binding: "CALLER_LIMIT", periodSeconds: 60 },
      },
    },
    {
      ...base,
      prefix: "/jwt",
      origin: `http://localhost:${ORIGIN_PORT}`,
      access: {
        kind: "jwt",
        jwksUrl: `${base.origin}/jwks`,
        issuer: "https://issuer.example",
        audience: "app",
        algorithms: ["ES256"],
      },
    },
    {
      ...base,
      prefix: "/limited",
      limits: { perAddress: { binding: "ADDRESS_LIMIT", periodSeconds: 10 } },
    },
    {
      ...base,
      prefix: "/web",
      websocket: true,
      cors: { origins: ["https://app.example"], credentials: true },
    },
    { ...base, prefix: "/slow", originTimeoutSeconds: 1 },
    { ...base, prefix: "/raw", origin: `http://127.0.0.1:${RAW_ORIGIN_PORT}` },
    { ...base, prefix: "/down", origin: "http://127.0.0.1:1" },
  ],
} satisfies GatewayConfig;
