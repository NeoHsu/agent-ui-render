#!/usr/bin/env bash
# Print the one agent-ui-render binary this Skill should use for the current task.
set -euo pipefail

repo_root="$(git rev-parse --show-toplevel 2>/dev/null || true)"
if [[ -n "$repo_root" &&
	-f "$repo_root/crates/agent-ui-render-cli/Cargo.toml" ]]; then
	if ! command -v cargo >/dev/null 2>&1; then
		echo "agent-ui-render source checkout found, but cargo is unavailable" >&2
		exit 1
	fi
	(cd "$repo_root" && cargo build --quiet --release --locked -p agent-ui-render)
	candidate="$repo_root/target/release/agent-ui-render"
	if [[ -x "${candidate}.exe" ]]; then
		candidate="${candidate}.exe"
	fi
	if [[ ! -x "$candidate" ]]; then
		echo "agent-ui-render build completed without an executable at $candidate" >&2
		exit 1
	fi
	printf '%s\n' "$candidate"
	exit 0
fi

command -v agent-ui-render 2>/dev/null || true
