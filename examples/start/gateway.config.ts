import type { GatewayConfig } from "edgewicket";

const ORIGIN = "http://127.0.0.1:3461";

/**
 * Both routes go to one server to keep this small. An open route beside a
 * guarded one protects only by path, so in earnest let the server check its
 * guarded paths itself, or give them a server of their own.
 */
export default {
  routes: [
    {
      prefix: "/hello",
      origin: ORIGIN,
      methods: ["GET"],
      maxBodyBytes: 0,
      access: { kind: "open" },
      limits: { perAddress: { binding: "ADDRESS_LIMIT", periodSeconds: 60 } },
    },
    {
      prefix: "/orders",
      origin: ORIGIN,
      removePrefix: true,
      methods: ["GET", "POST"],
      maxBodyBytes: 1_000_000,
      access: { kind: "key" },
      limits: {
        perAddress: { binding: "ADDRESS_LIMIT", periodSeconds: 60 },
        perCaller: { binding: "CALLER_LIMIT", periodSeconds: 60 },
      },
    },
  ],
} satisfies GatewayConfig;
