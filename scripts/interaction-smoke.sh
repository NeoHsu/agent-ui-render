#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

CHROME="${CHROME_BIN:-}"
if [[ -z "$CHROME" ]]; then
	for candidate in \
		google-chrome \
		google-chrome-stable \
		chromium \
		chromium-browser \
		"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
		if command -v "$candidate" >/dev/null 2>&1; then
			CHROME="$(command -v "$candidate")"
			break
		fi
		if [[ -x "$candidate" ]]; then
			CHROME="$candidate"
			break
		fi
	done
fi
if [[ -z "$CHROME" ]]; then
	echo "interaction smoke skipped: Chrome/Chromium not found" >&2
	exit 2
fi

(cd renderer-vue && bun run build)
mkdir -p target/visual-smoke
INPUT="${INTERACTION_INPUT:-examples/v2-chart-showcase.input.json}"
HTML="${INTERACTION_HTML:-target/visual-smoke/v2-chart-showcase.html}"
LITE_HTML="${INTERACTION_LITE_HTML:-target/visual-smoke/revenue-lite.html}"
V3_INPUT="${V3_INTERACTION_INPUT:-examples/v3-tabbed-fleet.input.json}"
V3_HTML="${V3_INTERACTION_HTML:-target/visual-smoke/v3-tabbed-fleet.html}"
V3_STATIC_HTML="${V3_INTERACTION_STATIC_HTML:-target/visual-smoke/v3-tabbed-fleet.static.html}"
CONFIG="${INTERACTION_CONFIG-scripts/fixtures/interaction.config.json}"
STARTUP_BUDGET_MS="${INTERACTION_STARTUP_BUDGET_MS:-8000}"
LEGACY_SWITCH_BUDGET_MS="${V3_LEGACY_SWITCH_BUDGET_MS:-1000}"
ADVANCED_SWITCH_BUDGET_MS="${V3_ADVANCED_SWITCH_BUDGET_MS:-2000}"
V3_ONLY="${V3_INTERACTION_ONLY:-0}"
for value in "$STARTUP_BUDGET_MS" "$LEGACY_SWITCH_BUDGET_MS" "$ADVANCED_SWITCH_BUDGET_MS"; do
	if [[ ! "$value" =~ ^[1-9][0-9]*$ ]]; then
		echo "interaction budgets must be positive integers" >&2
		exit 2
	fi
done
if [[ "$V3_ONLY" != "0" && "$V3_ONLY" != "1" ]]; then
	echo "V3_INTERACTION_ONLY must be 0 or 1" >&2
	exit 2
fi
CONFIG_ARGS=()
if [[ -n "$CONFIG" ]]; then
	CONFIG_ARGS+=(--config "$CONFIG")
fi
if [[ "$V3_ONLY" != "1" ]]; then
	cargo run --quiet -- "${CONFIG_ARGS[@]}" render html "$INPUT" "$HTML" >/dev/null
	cargo run --quiet -- "${CONFIG_ARGS[@]}" render html \
		examples/revenue-overview.input.json "$LITE_HTML" >/dev/null
	LITE_BYTES="$(wc -c <"$LITE_HTML" | tr -d '[:space:]')"
	if ((LITE_BYTES >= 250000)); then
		echo "lite renderer HTML is unexpectedly large: $LITE_BYTES bytes" >&2
		exit 1
	fi
fi
cargo run --quiet -- render html "$V3_INPUT" "$V3_HTML" >/dev/null
cargo run --quiet -- render static-html "$V3_INPUT" "$V3_STATIC_HTML" >/dev/null

PORT="$({
	python3 - <<'PY'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PY
} | tr -d '[:space:]')"
PROFILE="$(mktemp -d "${TMPDIR:-/tmp}/agent-ui-interaction-smoke.XXXXXX")"
LOG="$PROFILE/chrome.log"

INITIAL_HTML="$HTML"
if [[ "$V3_ONLY" == "1" ]]; then
	INITIAL_HTML="$V3_HTML"
fi

"$CHROME" \
	--headless \
	--disable-gpu \
	--disable-dev-shm-usage \
	--no-sandbox \
	--allow-file-access-from-files \
	--remote-debugging-address=127.0.0.1 \
	--remote-debugging-port="$PORT" \
	--user-data-dir="$PROFILE/profile" \
	"file://$ROOT/$INITIAL_HTML" \
	>"$LOG" 2>&1 &
CHROME_PID=$!
# Invoked indirectly by the EXIT trap below.
# shellcheck disable=SC2329
cleanup() {
	kill "$CHROME_PID" 2>/dev/null || true
	wait "$CHROME_PID" 2>/dev/null || true
	rm -rf "$PROFILE" 2>/dev/null || true
}
trap cleanup EXIT

SCREENSHOT_ARGS=()
if [[ -n "${INTERACTION_SCREENSHOT_DIR:-}" ]]; then
	if [[ "$INTERACTION_SCREENSHOT_DIR" != "target/visual-smoke/interactions" ]]; then
		echo "INTERACTION_SCREENSHOT_DIR must be target/visual-smoke/interactions" >&2
		exit 2
	fi
	SCREENSHOT_ARGS+=("capture")
fi
V3_SCREENSHOT_ARGS=()
if [[ -n "${V3_SCREENSHOT_DIR:-}" ]]; then
	if [[ "$V3_SCREENSHOT_DIR" != "target/visual-smoke/v3" && "$V3_SCREENSHOT_DIR" != "docs/assets/screenshots" ]]; then
		echo "V3_SCREENSHOT_DIR must be target/visual-smoke/v3 or docs/assets/screenshots" >&2
		exit 2
	fi
	mkdir -p "$V3_SCREENSHOT_DIR"
	V3_SCREENSHOT_ARGS+=("$V3_SCREENSHOT_DIR")
fi

for _ in $(seq 1 100); do
	if curl --silent --fail "http://127.0.0.1:$PORT/json" >/dev/null; then
		if [[ "$V3_ONLY" != "1" ]]; then
			bun scripts/interaction-smoke.ts \
				"$PORT" \
				"$STARTUP_BUDGET_MS" \
				"file://$ROOT/$LITE_HTML" \
				"${SCREENSHOT_ARGS[@]}"
		fi
		bun scripts/v3-interaction-smoke.ts \
			"$PORT" \
			"$STARTUP_BUDGET_MS" \
			"$LEGACY_SWITCH_BUDGET_MS" \
			"$ADVANCED_SWITCH_BUDGET_MS" \
			"file://$ROOT/$V3_HTML" \
			"file://$ROOT/$V3_STATIC_HTML" \
			"${V3_SCREENSHOT_ARGS[@]}"
		exit 0
	fi
	sleep 0.2
done

echo "Chrome DevTools endpoint did not become ready" >&2
cat "$LOG" >&2
exit 1
