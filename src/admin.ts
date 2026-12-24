import { declaredLengthOf } from "./body.js";
import type { Environment } from "./environment.js";
import { isKeyHash, UNPRINTABLE } from "./key-format.js";
import type { KeyCheck } from "./keys.js";
import { KEYS_PATH } from "./names.js";
import { Refusal } from "./problem.js";

const MAX_BODY_BYTES = 4096;
const MAX_NAME_LENGTH = 100;

async function digestOf(text: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
}

async function requireAdmin(request: Request, token: string): Promise<void> {
  const sent = request.headers.get("authorization") ?? "";
  const isAdmin = crypto.subtle.timingSafeEqual(
    await digestOf(sent),
    await digestOf(`Bearer ${token}`),
  );
  if (isAdmin) return;
  throw new Refusal("admin_token_invalid", { "www-authenticate": "Bearer" });
}

async function newKeyIn(request: Request) {
  const length = declaredLengthOf(request);
  if (length === null || length > MAX_BODY_BYTES) {
    throw new Refusal("body_invalid");
  }
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    throw new Refusal("body_invalid");
  }
  const name = "name" in body ? body.name : null;
  const hash = "hash" in body ? body.hash : null;
  if (typeof name !== "string" || name.trim() === "") {
    throw new Refusal("body_invalid");
  }
  if (name.length > MAX_NAME_LENGTH || name.search(UNPRINTABLE) !== -1) {
    throw new Refusal("body_invalid");
  }
  if (typeof hash !== "string" || !isKeyHash(hash)) {
    throw new Refusal("body_invalid");
  }
  return { name, hash };
}

/** Creates, lists and revokes API keys. Not there at all until the admin token is set. */
export async function adminAnswer(
  request: Request,
  path: string,
  { environment, keys }: { environment: Environment; keys: KeyCheck },
): Promise<Response> {
  const token = environment.adminToken();
  if (token === null) throw new Refusal("route_not_found");
  await requireAdmin(request, token);
  const store = environment.keyStore();

  if (path === KEYS_PATH && request.method === "GET") {
    return Response.json({ data: await store.list() });
  }
  if (path === KEYS_PATH && request.method === "POST") {
    const { name, hash } = await newKeyIn(request);
    const added = await store.add(name, hash);
    if (typeof added === "string") throw new Refusal(added);
    return Response.json(added, { status: 201 });
  }
  const id = path.slice(`${KEYS_PATH}/`.length);
  if (id !== "" && request.method === "DELETE") {
    if (!(await store.revoke(id))) throw new Refusal("key_not_found");
    keys.forget(id);
    return new Response(null, { status: 204 });
  }
  const allow = path === KEYS_PATH ? "GET, POST" : "DELETE";
  throw new Refusal("method_not_allowed", { allow });
}
