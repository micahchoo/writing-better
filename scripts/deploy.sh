#!/bin/sh
# Build, copy into the two development vaults, reload the plugin in each.
set -e
cd "$(dirname "$0")/.."
npm run build --silent 2>&1 | grep -v 'npm warn' || true
for pair in "marginalian:../marginalian/marginalian" "keep-writing:../../keep-writing"; do
  vault=${pair%%:*}; dir=${pair#*:}/.obsidian/plugins/writing-better
  cp main.js manifest.json styles.css "$dir/"
  obsidian vault="$vault" plugin:reload id=writing-better 2>/dev/null
done
