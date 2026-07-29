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

for workflow in .github/workflows/ci.yml "$RELEASE_WORKFLOW"; do
	if ! grep -Fq './scripts/interaction-smoke.sh' "$workflow"; then
		echo "$workflow must run the v2/v3 browser interaction smoke" >&2
		exit 1
	fi
	if ! grep -Fq './scripts/capture-v3-showcase.sh --verify-only' "$workflow"; then
		echo "$workflow must verify committed v3 screenshot markers and dimensions" >&2
		exit 1
	fi
	if ! grep -Fq './scripts/check-generated.sh' "$workflow"; then
		echo "$workflow must reject generated renderer drift after a frozen build" >&2
		exit 1
	fi
	if ! grep -Fq 'python3 scripts/sync_version.py --check' "$workflow"; then
		echo "$workflow must verify release-coupled version surfaces" >&2
		exit 1
	fi
done

if ! grep -Fq 'skill check --discover' dist-workspace.toml; then
	echo "cargo-dist installers must remind users to discover stale Skill copies" >&2
	exit 1
fi
if ! grep -Fq 'python3 scripts/check_skill_contract.py' scripts/check-doc-examples.sh; then
	echo "documentation checks must compare Skill summaries with bundled schemas" >&2
	exit 1
fi

echo "OK: workflow syntax, Action pins, release assets, generated assets, versions, Skill contract, and v3 delivery gates are valid."
