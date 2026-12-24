#!/bin/sh
# Bundles both examples the way a deploy would, without an account and without deploying.
set -eu
cd "$(dirname "$0")/.."
for example in examples/*/wrangler.jsonc; do
  node node_modules/wrangler/bin/wrangler.js deploy --dry-run --config "$example" --outdir "$(mktemp -d)"
done
