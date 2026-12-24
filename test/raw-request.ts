import { connect, createServer } from "node:net";
import { GATEWAY_PORT, RAW_ORIGIN_PORT } from "./ports.ts";

/** Sends the lines exactly as they are: `fetch` would tidy the path and the headers first. */
export function rawRequest(
  requestLine: string,
  headers: readonly string[] = [],
  body = "",
): Promise<{ status: number; body: string }> {
  const lines = [requestLine, "Host: gateway.test", ...headers];
  const { promise, resolve, reject } = Promise.withResolvers<{
    status: number;
    body: string;
  }>();
  let answer = "";
  const socket = connect(GATEWAY_PORT, "127.0.0.1", () =>
    socket.write(`${lines.join("\r\n")}\r\nConnection: close\r\n\r\n${body}`),
  );
  socket.on("data", (chunk) => {
    answer += chunk.toString();
  });
  socket.on("error", reject);
  socket.on("close", () =>
    resolve({
      status: Number(answer.split(" ")[1]),
      body: answer.slice(answer.indexOf("\r\n\r\n") + 4),
    }),
  );
  return promise;
}

const HANG_UP_MS = 300;

/** Sends a part of a body in chunks, then hangs up. */
export async function brokenUpload(path: string, part: string): Promise<void> {
  const size = part.length.toString(16);
  const head = `POST ${path} HTTP/1.1\r\nHost: gateway.test\r\nTransfer-Encoding: chunked`;
  const socket = connect(GATEWAY_PORT, "127.0.0.1", () =>
    socket.write(`${head}\r\n\r\n${size}\r\n${part}\r\n`),
  );
  await Bun.sleep(HANG_UP_MS);
  socket.destroy();
  await Bun.sleep(HANG_UP_MS);
}

/** An origin that keeps what arrives on the wire. It answers a request in chunks once that is complete. */
export function startRawOrigin() {
  let received = "";
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.on("data", (chunk) => {
      const isEarly = received === "" && chunk.includes("/raw/early");
      received += chunk.toString();
      if (isEarly) {
        socket.write("HTTP/1.1 200 OK\r\nContent-Length: 9\r\n\r\nok");
      }
      if (!received.endsWith("\r\n0\r\n\r\n")) return;
      socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok");
    });
  }).listen(RAW_ORIGIN_PORT, "127.0.0.1");
  return {
    take() {
      const taken = received;
      received = "";
      return taken;
    },
    stop: () => server.close(),
  };
}
