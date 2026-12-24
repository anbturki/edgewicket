import { Refusal } from "./problem.js";

/** `fetch` cannot send these with a body. */
const BODILESS = ["GET", "HEAD"];

/** The length HTTP holds the caller to, `null` for a body sent in chunks. */
export function declaredLengthOf({ headers }: Request): number | null {
  const length = headers.get("content-length");
  if (length === null || headers.has("transfer-encoding")) return null;
  return Number(length);
}

/** How a body that has no declared length can fail on its way. */
export interface BodyFailures {
  onTooLarge(): void;
  onBroken(): void;
}

/**
 * The body, counted when its length is not known. The runtime sends a stream
 * that fails as if it had ended there, and the origin would take half a file
 * for a whole one. So a failure is reported and the stream stays open, for the
 * caller of this to end the whole request.
 */
export function limitedBodyOf(
  request: Request,
  maxBytes: number,
  { onTooLarge, onBroken }: BodyFailures,
): ReadableStream | null {
  const declared = declaredLengthOf(request);
  if (declared !== null && declared > maxBytes) {
    throw new Refusal("body_too_large");
  }
  const { body, method } = request;
  if (body !== null && BODILESS.includes(method)) {
    throw new Refusal("body_invalid");
  }
  if (body === null || declared !== null) return body;
  let size = 0;
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, controller) {
      size += chunk.byteLength;
      if (size <= maxBytes) return controller.enqueue(chunk);
      onTooLarge();
      await new Promise(() => {});
    },
  });
  body.pipeTo(writable, { preventAbort: true }).catch(onBroken);
  return readable;
}
