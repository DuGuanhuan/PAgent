#!/bin/sh
set -eu
cd "$(dirname "$0")"
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || (major === 22 && minor < 19)) { console.error("需要 Node.js >=22.19"); process.exit(1); }'
if [ ! -d node_modules/three ] || [ ! -d node_modules/@fontsource/dm-sans ] || [ ! -d node_modules/@fontsource/instrument-serif ] || [ ! -d node_modules/@earendil-works/pi-agent-core ] || [ ! -d node_modules/cheerio ] || [ ! -d node_modules/playwright-core ]; then
  npm ci
fi
exec npm start
