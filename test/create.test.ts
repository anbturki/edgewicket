import { afterAll, expect, test } from "bun:test";
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startOrigin } from "./origin.ts";
import { ORIGIN_PORT } from "./ports.ts";
import { startWrangler } from "./wrangler-dev.ts";

const work = await mkdtemp(join(tmpdir(), "edgewicket-create-"));
const origin = `http://127.0.0.1:${ORIGIN_PORT}`;
const OFFLINE = ["--no-sign-in-check", "--no-install"];

afterAll(() => rm(work, { recursive: true, force: true }));

async function cli(args: string[], env: Record<string, string> = {}) {
  const command = Bun.spawn(["node", "dist/cli.js", ...args], {
    env: { PATH: process.env.PATH, HOME: work, ...env },
    stdin: "ignore",
    stderr: "pipe",
  });
  const out = await new Response(command.stdout).text();
  const error = await new Response(command.stderr).text();
  return { out, error, exitCode: await command.exited };
}

const secretIn = (text: string, name: string) =>
  new RegExp(`^${name}=(.+)$`, "m").exec(text)?.[1] ?? "";

test("a created project runs, and routes to its backends", async () => {
  const folder = join(work, "shop gateway");
  const created = await cli([
    ...["create", folder, "--open", `/hello=${origin}/`],
    ...["--key", `/orders=${origin}`, "--remove-prefix", "/orders"],
    ...["--address-limit", "50", "--limit-period", "10", ...OFFLINE],
  ]);
  expect(created).toMatchObject({ error: "", exitCode: 0 });
  expect(created.out).toContain("npm install && npm run dev");
  const secrets = await readFile(join(folder, ".dev.vars"), "utf8");
  const adminToken = secretIn(secrets, "ADMIN_TOKEN");
  expect(created.out).not.toContain(adminToken);
  expect((await lstat(join(folder, ".dev.vars"))).mode & 0o777).toBe(0o600);

  await mkdir(join(folder, "node_modules"));
  await symlink(process.cwd(), join(folder, "node_modules", "edgewicket"));
  const server = startOrigin({ keys: [] });
  const gateway = await startWrangler(join(folder, "wrangler.jsonc"), {});
  try {
    const hello = await fetch(`${gateway.url}/hello/a`);
    expect(await hello.json()).toMatchObject({
      path: "/hello/a",
      headers: { "x-gateway-secret": secretIn(secrets, "ORIGIN_SECRET") },
    });
    expect((await fetch(`${gateway.url}/orders/7`)).status).toBe(401);
    const { out } = await cli(["keys", "create", "till"], {
      EDGEWICKET_URL: gateway.url,
      EDGEWICKET_ADMIN_TOKEN: adminToken,
    });
    const key = /^key +(\S+)$/m.exec(out)?.[1] ?? "";
    const order = await fetch(`${gateway.url}/orders/7`, {
      headers: { "x-gateway-key": key },
    });
    expect(await order.json()).toMatchObject({ path: "/7" });
  } finally {
    await gateway.stop();
    await server.stop(true);
  }
}, 90_000);

test("nothing is written over a folder in use, through a link, or from wrong settings", async () => {
  const target = join(work, "target");
  await mkdir(target);
  await symlink(target, join(work, "link"));
  const backend = ["--open", `/hello=${origin}`, ...OFFLINE];
  const linked = await cli(["create", join(work, "link"), ...backend]);
  expect(linked.error).toContain("is not a folder");
  expect(await readdir(target)).toEqual([]);
  expect((await cli(["create", work, ...backend])).error).toContain(
    "is not empty",
  );
  const wrong = await cli([
    ...["create", join(work, "wrong"), ...OFFLINE],
    ...["--open", "/hello=http://hello.example.com"],
  ]);
  expect(wrong.error).toContain("origin must be an https address");
  expect(await readdir(work)).not.toContain("wrong");
});
