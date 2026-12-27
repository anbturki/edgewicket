#!/usr/bin/env node
import { parseArgs } from "node:util";
import { create as createProject } from "./create/command.js";
import {
  hashOfKey,
  type KeyRecord,
  newKey,
  UNPRINTABLE,
} from "./key-format.js";
import { KEYS_PATH } from "./names.js";
import { UsageError } from "./usage-error.js";

const USAGE = `Makes the project of a gateway, and its API keys.

  edgewicket create [folder]      makes a project; see edgewicket create --help
  edgewicket keys create <name>
  edgewicket keys list
  edgewicket keys revoke <id>

The commands for keys read:

EDGEWICKET_URL          where the gateway runs, such as https://api.example.com
EDGEWICKET_ADMIN_TOKEN  the ADMIN_TOKEN secret of the Worker
`;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

const printable = (text: string) => text.replace(UNPRINTABLE, "?");
const print = (text: string) => process.stdout.write(`${text}\n`);

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new UsageError(`Set ${name}.`);
  return value;
}

function gatewayUrl(): URL {
  const text = setting("EDGEWICKET_URL");
  if (!URL.canParse(text)) {
    throw new UsageError("EDGEWICKET_URL is not an address.");
  }
  const url = new URL(text);
  if (url.protocol !== "https:" && !LOCAL_HOSTS.includes(url.hostname)) {
    throw new UsageError("EDGEWICKET_URL must begin with https://.");
  }
  return url;
}

function problemOf(answer: unknown, status: number): string {
  if (typeof answer === "object" && answer !== null && "detail" in answer) {
    return printable(String(answer.detail));
  }
  return `The gateway answered ${status}. Is the address right?`;
}

async function call<Answer>(
  method: string,
  path: string,
  body?: object,
): Promise<Answer> {
  const response = await fetch(new URL(path, gatewayUrl()), {
    method,
    redirect: "error",
    headers: {
      authorization: `Bearer ${setting("EDGEWICKET_ADMIN_TOKEN")}`,
      "content-type": "application/json",
    },
    body: body && JSON.stringify(body),
  });
  const answer = await response.json().catch(() => null);
  if (response.ok) return answer as Answer;
  throw new Error(problemOf(answer, response.status));
}

async function create(name: string) {
  const key = newKey();
  const hash = await hashOfKey(key);
  const { id } = await call<KeyRecord>("POST", KEYS_PATH, { name, hash });
  print(`id   ${id}\nkey  ${key}`);
  print("The key is not stored and will not be shown again.");
}

async function list() {
  const { data } = await call<{ data: KeyRecord[] }>("GET", KEYS_PATH);
  for (const { id, created_at, name } of data) {
    print([id, created_at, name].map(printable).join("  "));
  }
}

async function revoke(id: string) {
  await call<null>("DELETE", `${KEYS_PATH}/${encodeURIComponent(id)}`);
  print("Revoked. Running instances may accept it until their cache ends.");
}

async function run(args: string[]) {
  if (args[0] === "create") return createProject(args.slice(1));
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { help: { type: "boolean", short: "h" } },
  });
  const [group, action, target, ...rest] = positionals;
  if (values.help || group === undefined) return print(USAGE);
  const isWellFormed = group === "keys" && !rest.length;
  if (isWellFormed && action === "create" && target) return create(target);
  if (isWellFormed && action === "list" && !target) return list();
  if (isWellFormed && action === "revoke" && target) return revoke(target);
  throw new UsageError(`This command does not exist.\n\n${USAGE}`);
}

run(process.argv.slice(2)).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
