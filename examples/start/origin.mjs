// A server to try the gateway with. It answers only what came through the gateway.
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const PORT = 3461;
const digestOf = (text) => createHash("sha256").update(text).digest();
const expected = digestOf(process.env.ORIGIN_SECRET ?? "");

function isFromGateway({ headers }) {
  const sent = headers["x-gateway-secret"];
  return Boolean(sent) && timingSafeEqual(digestOf(sent), expected);
}

createServer((request, response) => {
  response.setHeader("content-type", "application/json");
  if (!isFromGateway(request)) {
    response.writeHead(403).end('{"error":"not from the gateway"}\n');
    return;
  }
  const { method, url, headers } = request;
  const caller = headers["x-gateway-caller"] ?? "anyone";
  response.end(`${JSON.stringify({ method, url, caller })}\n`);
}).listen(PORT, "127.0.0.1");
