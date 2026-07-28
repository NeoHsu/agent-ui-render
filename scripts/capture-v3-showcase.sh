#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

OUTPUT_DIR="docs/assets/screenshots"
SCREENSHOTS=(
	"v3-tabbed-fleet-light.png:1600:1800"
	"v3-tabbed-fleet-dark.png:1600:1800"
	"v3-tabbed-fleet-mobile.png:390:844"
)

verify_screenshots() {
	python3 - "$OUTPUT_DIR" "${SCREENSHOTS[@]}" <<'PY'
from pathlib import Path
import hashlib
import struct
import sys

output_dir = Path(sys.argv[1])
for entry in sys.argv[2:]:
    filename, expected_width, expected_height = entry.split(":")
    path = output_dir / filename
    data = path.read_bytes()
    if not data.startswith(b"\x89PNG\r\n\x1a\n") or not data.endswith(
        b"\x00\x00\x00\x00IEND\xaeB\x60\x82"
    ):
        raise SystemExit(f"incomplete PNG capture: {path}")
    width, height = struct.unpack(">II", data[16:24])
    expected = (int(expected_width), int(expected_height))
    if (width, height) != expected:
        raise SystemExit(
            f"unexpected PNG dimensions {width}x{height}; expected "
            f"{expected[0]}x{expected[1]}: {path}"
        )
    digest = hashlib.sha256(data).hexdigest()
    print(f"{digest}  {path} ({width}x{height})")
PY
}

if [[ "${1:-}" == "--verify-only" ]]; then
	if (( $# != 1 )); then
		echo "Usage: $0 [--verify-only]" >&2
		exit 2
	fi
	verify_screenshots
	exit 0
fi
if (( $# != 0 )); then
	echo "Usage: $0 [--verify-only]" >&2
	exit 2
fi

for entry in "${SCREENSHOTS[@]}"; do
	rm -f "$OUTPUT_DIR/${entry%%:*}"
done
V3_INTERACTION_ONLY=1 \
	V3_SCREENSHOT_DIR="$OUTPUT_DIR" \
	./scripts/interaction-smoke.sh
verify_screenshots
