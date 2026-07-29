#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

EXPECTED=(
  generated/renderer-lite.js
  generated/renderer.js
  generated/renderer.css
)

for path in "${EXPECTED[@]}"; do
  if [[ ! -f "$path" ]]; then
    echo "generated asset is missing: $path" >&2
    exit 1
  fi
  if ! git ls-files --error-unmatch "$path" >/dev/null 2>&1; then
    echo "generated asset is not tracked: $path" >&2
    exit 1
  fi
done

untracked="$(git ls-files --others --exclude-standard -- generated/)"
if [[ -n "$untracked" ]]; then
  echo "unexpected untracked generated assets:" >&2
  printf '%s\n' "$untracked" >&2
  exit 1
fi

if ! git diff --quiet -- generated/; then
  echo "generated renderer assets differ from the index after a frozen build." >&2
  echo "Remove renderer-vue/node_modules, run bun install --frozen-lockfile, rebuild, stage generated/, and rerun this check." >&2
  git diff --stat -- generated/ >&2
  exit 1
fi

printf 'OK: generated renderer assets match the index (%s files).\n' "${#EXPECTED[@]}"
