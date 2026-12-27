import { readFileSync } from "node:fs";

interface Manifest {
  readonly version: string;
  readonly devDependencies: { readonly wrangler: string };
}

const manifest: Manifest = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

export const EDGEWICKET_VERSION = manifest.version;
/** The version the gateway is tested with, or a later one. */
export const WRANGLER_RANGE = `^${manifest.devDependencies.wrangler}`;
