#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

ACTIONLINT_BIN="${ACTIONLINT_BIN:-}"
if [[ -z "$ACTIONLINT_BIN" ]]; then
	if command -v actionlint >/dev/null 2>&1; then
		ACTIONLINT_BIN="$(command -v actionlint)"
	elif command -v go >/dev/null 2>&1 && [[ -x "$(go env GOPATH)/bin/actionlint" ]]; then
		ACTIONLINT_BIN="$(go env GOPATH)/bin/actionlint"
	else
		echo "actionlint not found. Install pinned tools with: mise install" >&2
		exit 127
	fi
fi

"$ACTIONLINT_BIN" .github/workflows/*.yml

unpinned="$({
	grep -HnE '^[[:space:]]*(- )?uses:' .github/workflows/*.yml || true
} | grep -Ev '@[0-9a-f]{40}([[:space:]]|$)' || true)"
if [[ -n "$unpinned" ]]; then
	echo "GitHub Actions must use immutable 40-character commit SHAs:" >&2
	echo "$unpinned" >&2
	exit 1
fi

RELEASE_WORKFLOW=.github/workflows/release.yml
if ! grep -Fq "find artifacts -type f -print0" "$RELEASE_WORKFLOW"; then
	echo "Release publishing must enumerate files recursively instead of passing artifact directories to gh release create." >&2
	exit 1
fi
if grep -Eq 'gh release create .* artifacts/\*' "$RELEASE_WORKFLOW"; then
	echo "Release publishing must not pass artifacts/* directly to gh release create." >&2
	exit 1
fi

echo "OK: workflow syntax, Action pins, and release asset enumeration are valid."
