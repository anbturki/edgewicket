import { afterAll, beforeAll, expect, test } from "bun:test";
import { startWrangler } from "../wrangler-dev.ts";

const { PUBLISHABLE_KEY = "", USER_TOKEN = "" } = process.env;
let gateway: Awaited<ReturnType<typeof startWrangler>>;

beforeAll(async () => {
  gateway = await startWrangler("test/module/wrangler.jsonc", {
    ORIGIN_SECRET: `origin-${crypto.randomUUID()}`,
  });
}, 90_000);

afterAll(() => gateway?.stop());

test("rowdoor behind the gateway keeps its own keys, users and answers", async () => {
  const todos = `${gateway.url}/rest/v1/todos`;
  const headers = {
    apikey: PUBLISHABLE_KEY,
    authorization: `Bearer ${USER_TOKEN}`,
    "content-type": "application/json",
    prefer: "return=representation",
  };
  const body = JSON.stringify({ title: "Through the gateway" });
  const added = await fetch(todos, { method: "POST", headers, body });
  expect(added.status).toBe(201);

  const read = await fetch(`${todos}?select=title,owner&title=like.Through*`, {
    headers,
  });
  expect(await read.json()).toEqual([
    { title: "Through the gateway", owner: "ada" },
  ]);

  const refused = await fetch(todos, { headers: { apikey: "wrong" } });
  expect(refused.status).toBe(401);
  expect(refused.headers.get("content-type")).toContain("json");
});
