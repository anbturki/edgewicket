import { gzipSync } from "bun";
import { ORIGIN_PORT } from "./ports.ts";

export interface Echo {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

const SLOW_MS = 3000;
const TICK_MS = 300;

function ticks(): ReadableStream {
  return new ReadableStream({
    async start(controller) {
      controller.enqueue("data: first\n\n");
      await Bun.sleep(TICK_MS);
      controller.enqueue("data: second\n\n");
      controller.close();
    },
  });
}

/** A server behind the gateway: it echoes a request, or does what the end of its path says. */
export function startOrigin(jwks: object) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port: ORIGIN_PORT,
    websocket: {
      message(socket, message) {
        socket.send(`echo ${message}`);
      },
    },
    async fetch(request, server) {
      const { pathname, search } = new URL(request.url);
      if (pathname === "/jwks") return Response.json(jwks);
      if (pathname.endsWith("/socket")) {
        const headers = { "sec-websocket-protocol": "chat" };
        if (server.upgrade(request, { headers, data: undefined })) return;
      }
      if (pathname.endsWith("/stream")) {
        return new Response(ticks(), {
          headers: { "content-type": "text/event-stream" },
        });
      }
      if (pathname.endsWith("/moved")) {
        return new Response(null, {
          status: 302,
          headers: { location: `http://127.0.0.1:${ORIGIN_PORT}/there?a=1` },
        });
      }
      if (pathname.endsWith("/gzip")) {
        return new Response(gzipSync("squeezed"), {
          headers: { "content-encoding": "gzip" },
        });
      }
      if (pathname.startsWith("/slow")) await Bun.sleep(SLOW_MS);
      const echo: Echo = {
        method: request.method,
        path: `${pathname}${search}`,
        headers: request.headers.toJSON(),
        body: await request.text(),
      };
      return Response.json(echo, {
        headers: {
          "x-gateway-secret": "an origin that echoes too much",
          "access-control-allow-origin": "*",
          "cache-control": "public, max-age=60, s-maxage=600",
        },
      });
    },
  });
}
