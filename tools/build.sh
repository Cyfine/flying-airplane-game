#!/usr/bin/env bash
# Bundle the game: one ES module for the main thread, one for the terrain worker.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist/music
npx esbuild src/main.js --bundle --format=esm --target=es2022 --minify --sourcemap=external --outfile=dist/game.js --log-level=warning
npx esbuild src/world/terrain.worker.js --bundle --format=esm --target=es2022 --minify --outfile=dist/terrain.worker.js --log-level=warning
cp public/index.html dist/
cp music/*.mp3 dist/music/ 2>/dev/null || true
ls -la dist dist/music | head -20
