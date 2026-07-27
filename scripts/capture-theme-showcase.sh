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
	echo "theme showcase capture failed: Chrome/Chromium not found" >&2
	exit 2
fi

(cd renderer-vue && bun run build)
cargo build --quiet --bin agent-ui-render

BIN="$ROOT/target/debug/agent-ui-render"
INPUT="$ROOT/docs/assets/screenshots/markdown-brief.input.json"
OUTPUT_DIR="$ROOT/docs/assets/screenshots"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/agent-ui-theme-showcase.XXXXXX")"
PROFILE="$TMP/chrome-profile"
trap 'rm -rf "$TMP"' EXIT

for theme in report-light executive-clean technical-dark; do
	python3 - "$INPUT" "$TMP/$theme.input.json" "$theme" <<'PY'
import json
from pathlib import Path
import sys

source, destination, theme = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
payload = json.loads(source.read_text())
payload["theme"] = theme
destination.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
PY
	"$BIN" --quiet render html "$TMP/$theme.input.json" "$TMP/$theme.html"
	screenshot="$OUTPUT_DIR/markdown-brief-$theme.png"
	rm -f "$screenshot"
	"$CHROME" \
		--headless \
		--disable-gpu \
		--disable-dev-shm-usage \
		--no-sandbox \
		--hide-scrollbars \
		--force-device-scale-factor=1 \
		--window-size=1600,1800 \
		--virtual-time-budget=5000 \
		--user-data-dir="$PROFILE-$theme" \
		--screenshot="$screenshot" \
		"file://$TMP/$theme.html" \
		>/dev/null 2>&1 &
	chrome_pid=$!
	for _ in $(seq 1 100); do
		[[ -s "$screenshot" ]] && break
		kill -0 "$chrome_pid" 2>/dev/null || break
		sleep 0.1
	done
	kill "$chrome_pid" 2>/dev/null || true
	wait "$chrome_pid" 2>/dev/null || true
	test -s "$screenshot"
	python3 - "$screenshot" <<'PY'
from pathlib import Path
import struct
import sys

path = Path(sys.argv[1])
data = path.read_bytes()
if not data.startswith(b"\x89PNG\r\n\x1a\n") or not data.endswith(
    b"\x00\x00\x00\x00IEND\xaeB\x60\x82"
):
    raise SystemExit(f"incomplete PNG capture: {path}")
width, height = struct.unpack(">II", data[16:24])
if (width, height) != (1600, 1800):
    raise SystemExit(f"unexpected PNG dimensions {width}x{height}: {path}")
PY
	echo "captured $OUTPUT_DIR/markdown-brief-$theme.png"
done
