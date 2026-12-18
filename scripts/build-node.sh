#!/bin/sh
#
# Bundle routstrd for Node.js (22.13 or later, for node:sqlite) into one
# file, dist/node/routstrd.mjs, run as `node dist/node/routstrd.mjs`.
#
# Bun's built-in bun:sqlite, which routstrd and some of its dependencies
# import, is mapped to src/compat/bun-sqlite.ts, a wrapper over node:sqlite.
# The daemon runs from the same file (`routstrd daemon`), so the check for
# being the entry script in src/daemon/index.ts is turned off.
#
# esbuild is taken from $ESBUILD, else from PATH (`bun run build:node` puts
# node_modules/.bin there).

set -eu
cd "$(dirname "$0")/.."

exec "${ESBUILD:-esbuild}" src/index.ts \
	--bundle --platform=node --format=esm --target=node22 \
	--outfile=dist/node/routstrd.mjs \
	--alias:bun:sqlite=./src/compat/bun-sqlite.ts \
	--define:import.meta.main=false \
	--banner:js='import { createRequire as __createRequire } from "module"; const require = __createRequire(import.meta.url);' \
	--log-level=warning "$@"
