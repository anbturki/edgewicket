import { basename, resolve } from "node:path";
import { UsageError } from "../usage-error.js";
import { CREATE_USAGE, planOf, readFlags, type Settings } from "./flags.js";
import { parseRequired } from "./parse.js";
import {
  checkFolder,
  LOCAL_URL,
  type Plan,
  routesOf,
  writeProject,
} from "./project.js";
import { askPlan } from "./questions.js";
import { runProgram } from "./run-program.js";
import { askWrangler, credentialVariable, type SignIn } from "./sign-in.js";
import { openTerminal, print, type Terminal } from "./terminal.js";

const DEFAULT_FOLDER = "my-gateway";
const INSTALL_TIMEOUT_MS = 600_000;
const CHECK_TIMEOUT_MS = 120_000;
const PLAIN_PATH = /^[\w./-]+$/;
const DOCS = "https://github.com/anbturki/edgewicket/blob/main/docs";

const SIGNED_OUT = `You are not signed in to Cloudflare. You can go on: only a deploy needs it.
To sign in later, run this in the project:  npx wrangler login
Without a browser, set CLOUDFLARE_API_TOKEN: https://developers.cloudflare.com/fundamentals/api/get-started/create-token/
A free account is enough: https://dash.cloudflare.com/sign-up
`;

const quoted = (path: string) =>
  PLAIN_PATH.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;

const nameOf = (folder: string) =>
  basename(resolve(folder))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, 63)
    .replace(/-$/, "");

function describe({ email, accounts }: SignIn): string {
  const variable = credentialVariable();
  const source = variable ? `, with ${variable} from your environment` : "";
  const who = email ? ` as ${email}` : "";
  const lines = [`Signed in to Cloudflare${who}${source}.`];
  if (accounts.length > 1) {
    lines.push(
      `You have ${accounts.length} accounts: ${accounts.join(", ")}.`,
      "Put the account_id of the one to use in wrangler.jsonc before you deploy.",
    );
  }
  return `${lines.join("\n")}\n`;
}

function refusal(): UsageError {
  const variable = credentialVariable();
  const what = variable
    ? `Cloudflare refused ${variable} from your environment. Correct it, or unset it to go on without it.`
    : "Cloudflare refused your sign-in. Run `npx wrangler login`, then start again.";
  return new UsageError(`${what}\nNothing was written.`);
}

async function checkSignIn(terminal: Terminal | null): Promise<void> {
  print("Asking wrangler whether you are signed in to Cloudflare.");
  print("The first time, npm downloads wrangler for that.\n");
  while (true) {
    const signIn = await askWrangler();
    if (signIn.state === "signed-in") return print(describe(signIn));
    if (signIn.state === "signed-out") return print(SIGNED_OUT);
    if (signIn.state === "refused") throw refusal();
    const reason = signIn.problem ?? "no answer from Cloudflare.";
    const problem = `Could not check the sign-in: ${reason}`;
    if (terminal === null) {
      throw new UsageError(
        `${problem}\nTry again, or go on with --no-sign-in-check. Nothing was written.`,
      );
    }
    const triesAgain = await terminal.choose(problem, [
      { value: true, label: "Try again" },
      { value: false, label: "Go on without the check" },
    ]);
    if (!triesAgain) return;
  }
}

async function runNpm(folder: string, args: string[], timeoutMs: number) {
  const { succeeded, output, errors } = await runProgram("npm", args, {
    cwd: folder,
    timeoutMs,
  });
  if (succeeded) return;
  throw new Error(
    `${output}${errors}\nThe project is in ${folder}, but \`npm ${args.join(" ")}\` failed.\nTo try again:  cd ${quoted(folder)} && npm ${args.join(" ")}`,
  );
}

function printEnd(folder: string, plan: Plan, isInstalled: boolean) {
  const install = isInstalled ? "" : "npm install && ";
  print(`\nYour gateway is in ${folder}. Its config is valid.\n`);
  for (const { prefix, origin, access } of plan.backends) {
    print(`  ${prefix}  ->  ${origin}  (${access.kind})`);
  }
  if (plan.backends.some(({ origin }) => origin.startsWith("http:"))) {
    print("\nA deployed Worker cannot reach a server on this machine.");
    print("Before you deploy, put its public address in gateway.config.ts.");
  }
  print(`\nLet your servers check the secret in .dev.vars: ${DOCS}/origins.md`);
  print(`Create keys and deploy: ${DOCS}/create.md`);
  print(`\nStart it now, on ${LOCAL_URL}:\n`);
  print(`  cd ${quoted(folder)} && ${install}npm run dev\n`);
}

async function collect(settings: Settings, terminal: Terminal | null) {
  const folder =
    settings.folder ??
    (await terminal?.ask("Folder", parseRequired, DEFAULT_FOLDER)) ??
    DEFAULT_FOLDER;
  await checkFolder(folder);
  const given = settings.isComplete
    ? planOf(settings.values, nameOf(folder))
    : null;
  if (given !== null) routesOf(given.backends, given.limits.periodSeconds);
  if (settings.checksSignIn) await checkSignIn(terminal);
  if (given !== null) return { folder, plan: given };
  if (terminal === null) throw new UsageError(CREATE_USAGE);
  return { folder, plan: await askPlan(terminal, nameOf(folder)) };
}

export async function create(args: string[]): Promise<void> {
  const settings = readFlags(args);
  if (settings.wantsHelp) return print(CREATE_USAGE);
  if (!settings.isComplete && !process.stdin.isTTY) {
    throw new UsageError(
      `There is no terminal to ask in, so give the settings.\n\n${CREATE_USAGE}`,
    );
  }
  const terminal = settings.isComplete ? null : openTerminal();
  const { folder, plan } = await collect(settings, terminal).finally(() =>
    terminal?.close(),
  );
  await writeProject(folder, plan);
  if (settings.installs) {
    print("Running npm install.");
    await runNpm(folder, ["install"], INSTALL_TIMEOUT_MS);
    await runNpm(folder, ["run", "check"], CHECK_TIMEOUT_MS);
  }
  printEnd(folder, plan, settings.installs);
}
