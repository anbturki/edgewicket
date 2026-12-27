import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runProgram } from "./run-program.js";
import { WRANGLER_RANGE } from "./versions.js";

const DOWNLOAD_TIMEOUT_MS = 300_000;
const ASK_TIMEOUT_MS = 30_000;
/** Cloudflare's codes for a token or key it does not take. */
const REFUSED = /\[code: (6003|6103|6111|9103|9106|9109|10000|10001)\]/;
const CREDENTIAL_VARIABLES = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_API_KEY",
] as const;

export const SIGN_IN_STATES = [
  "signed-in",
  "signed-out",
  "refused",
  "unknown",
] as const;
export type SignInState = (typeof SIGN_IN_STATES)[number];

export interface SignIn {
  readonly state: SignInState;
  readonly email?: string;
  readonly accounts: readonly string[];
  /** Why there is no answer, when it is not Cloudflare that failed. */
  readonly problem?: string;
}

/** The credential wrangler takes from the environment, before its own sign-in. */
export const credentialVariable = () =>
  CREDENTIAL_VARIABLES.find((name) => process.env[name]);

interface WhoAmI {
  readonly loggedIn: boolean;
  readonly email?: string;
  readonly accounts?: readonly { readonly name: string }[];
}

function parseAnswer(output: string): WhoAmI | null {
  try {
    return JSON.parse(output);
  } catch {
    return null;
  }
}

function signInOf(output: string, errors: string): SignIn {
  const answer = parseAnswer(output);
  if (answer?.loggedIn) {
    const accounts = (answer.accounts ?? []).map(({ name }) => name);
    return { state: "signed-in", email: answer.email, accounts };
  }
  if (answer?.loggedIn === false) return { state: "signed-out", accounts: [] };
  const state = REFUSED.test(errors) ? "refused" : "unknown";
  return { state, accounts: [] };
}

/**
 * Asks from an empty folder, so that no `.env` or other wrangler of this one is used.
 * Its package.json stops npm from looking for a wrangler in the folders above.
 */
export async function askWrangler(): Promise<SignIn> {
  const cwd = await mkdtemp(join(tmpdir(), "edgewicket-"));
  const wrangler = ["--yes", "--package", `wrangler@${WRANGLER_RANGE}`, "--"];
  const run = (args: readonly string[], timeoutMs: number) =>
    runProgram("npx", [...wrangler, "wrangler", ...args], { cwd, timeoutMs });
  try {
    await writeFile(join(cwd, "package.json"), "{}");
    const download = await run(["--version"], DOWNLOAD_TIMEOUT_MS);
    if (!download.succeeded) {
      const problem = `npm could not download or start wrangler.\n${download.errors.trim()}`;
      return { state: "unknown", accounts: [], problem };
    }
    const { output, errors } = await run(["whoami", "--json"], ASK_TIMEOUT_MS);
    return signInOf(output, errors);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
