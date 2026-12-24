import type { GatewayConfig } from "../../src/index.ts";

export default {
  routes: [
    {
      prefix: "/rest/v1",
      origin: "http://127.0.0.1:3465",
      methods: ["GET", "POST"],
      maxBodyBytes: 10_000,
      access: { kind: "open" },
    },
  ],
} satisfies GatewayConfig;
