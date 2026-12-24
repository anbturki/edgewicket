import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GATEWAY_PORT } from "./ports.ts";

const START_MS = 60_000;
const POLL_MS = 200;

/** Runs a Worker in the real runtime on this machine. It needs no Cloudflare account and is given none. */
export async function startWrangler(
  config: string,
  vars: Readonly<Record<string, string>>,
) {
  const state = await mkdtemp(join(tmpdir(), "edgewicket-"));
  const url = `http://127.0.0.1:${GATEWAY_PORT}`;
  const args = Object.entries(vars).flatMap(([name, value]) => [
    "--var",
    `${name}:${value}`,
  ]);
  const { PATH, HOME } = process.env;
  const wrangler = Bun.spawn(
    [
      "node",
      "node_modules/wrangler/bin/wrangler.js",
      "dev",
      ...["--config", config, "--persist-to", state],
      ...["--ip", "127.0.0.1", "--port", String(GATEWAY_PORT)],
      ...args,
    ],
    {
      env: { PATH, HOME, CI: "1", WRANGLER_SEND_METRICS: "false" },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  let output = "";
  const collect = async (stream: ReadableStream<Uint8Array>) => {
    const decoder = new TextDecoder();
    for await (const chunk of stream) output += decoder.decode(chunk);
  };
  void collect(wrangler.stdout);
  void collect(wrangler.stderr);

  async function stop() {
    wrangler.kill();
    await wrangler.exited;
    await rm(state, { recursive: true, force: true });
  }

  const deadline = Date.now() + START_MS;
  while (!(await fetch(`${url}/_gateway/health`).catch(() => null))?.ok) {
    if (wrangler.exitCode !== null || Date.now() > deadline) {
      await stop();
      throw new Error(`wrangler dev did not start:\n${output}`);
    }
    await Bun.sleep(POLL_MS);
  }
  return { url, stop, output: () => output };
}
