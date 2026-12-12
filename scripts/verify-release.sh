#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

BIN="$ROOT/target/release/agent-ui-render"
TMPDIR="$(mktemp -d)"
trap 'rm -rf "$TMPDIR"' EXIT

python3 scripts/sync_version.py --check
./scripts/check-generated.sh

assert_not_contains() {
	local pattern="$1"
	local file="$2"
	if grep -Fq -- "$pattern" "$file"; then
		echo "unexpected '$pattern' in $file" >&2
		exit 1
	fi
}

cargo build --release --bin agent-ui-render

EXPECTED_VERSION="$(
	cargo metadata --no-deps --format-version 1 --locked |
		python3 -c 'import json, sys; packages = json.load(sys.stdin)["packages"]; print(next(package["version"] for package in packages if package["name"] == "agent-ui-render"))'
)"
ACTUAL_VERSION="$("$BIN" --version)"
if [[ "$ACTUAL_VERSION" != "agent-ui-render $EXPECTED_VERSION" ]]; then
	echo "release binary version mismatch: expected $EXPECTED_VERSION, got $ACTUAL_VERSION" >&2
	exit 1
fi
if [[ "${GITHUB_REF_TYPE:-}" == "tag" && "${GITHUB_REF_NAME:-}" != "v$EXPECTED_VERSION" ]]; then
	echo "release tag mismatch: expected v$EXPECTED_VERSION, got ${GITHUB_REF_NAME:-<empty>}" >&2
	exit 1
fi

"$BIN" --warnings-as-errors skill check skills/agent-ui-render

for schema in compact compact-v2 compact-v3 normalized normalized-v2 normalized-v3 spec spec-v2 spec-v3 config skill-compatibility; do
	"$BIN" schema print "$schema" >"$TMPDIR/$schema.schema.json"
	python3 -m json.tool "$TMPDIR/$schema.schema.json" >/dev/null
done

for input in examples/*.input.json; do
	"$BIN" validate "$input"
done

"$BIN" normalize examples/revenue-overview.input.json "$TMPDIR/revenue.normalized.json"
python3 -m json.tool "$TMPDIR/revenue.normalized.json" >/dev/null
"$BIN" plan examples/revenue-overview.input.json "$TMPDIR/revenue.spec.json"
python3 -m json.tool "$TMPDIR/revenue.spec.json" >/dev/null

"$BIN" render png examples/revenue-overview.input.json "$TMPDIR/revenue.png"
"$BIN" render discord examples/revenue-overview.input.json "$TMPDIR/discord.json"
"$BIN" render teams examples/revenue-overview.input.json "$TMPDIR/teams.json"
python3 - "$TMPDIR" <<'PY'
import base64, json, pathlib, sys
root = pathlib.Path(sys.argv[1])
chart = (root / 'revenue.png').read_bytes()
message = json.loads((root / 'discord.json').read_text(encoding='utf-8'))
assert chart.startswith(b'\x89PNG\r\n\x1a\n')
assert base64.b64decode(message['files'][0]['base64'], validate=True) == chart
assert message['payload_json']['attachments'][0]['filename'] == message['files'][0]['filename']
teams = json.loads((root / 'teams.json').read_text(encoding='utf-8'))
assert teams['attachment']['content']['type'] == 'AdaptiveCard'
assert base64.b64decode(teams['files'][0]['base64'], validate=True) == chart
assert any(item.get('id') == teams['files'][0]['slot'] for item in teams['attachment']['content']['body'])
PY

"$BIN" render html examples/revenue-overview.input.json "$TMPDIR/revenue.html"
"$BIN" render static-html examples/revenue-overview.input.json "$TMPDIR/revenue.static.html"
grep -q 'agent-ui-root' "$TMPDIR/revenue.html"
grep -q 'agent-ui-payload' "$TMPDIR/revenue.html"
assert_not_contains 'External Vega resource blocked' "$TMPDIR/revenue.html"
assert_not_contains "'unsafe-eval'" "$TMPDIR/revenue.html"
test "$(wc -c <"$TMPDIR/revenue.html")" -lt 250000
grep -q 'agent-ui-render' "$TMPDIR/revenue.static.html"
grep -q 'Revenue Overview' "$TMPDIR/revenue.static.html"

"$BIN" normalize examples/v2-chart-showcase.input.json "$TMPDIR/charts.normalized.json"
"$BIN" plan examples/v2-chart-showcase.input.json "$TMPDIR/charts.spec.json"
"$BIN" render html examples/v2-chart-showcase.input.json "$TMPDIR/charts.html"
"$BIN" render static-html examples/v2-chart-showcase.input.json "$TMPDIR/charts.static.html"
grep -q '"version":2' "$TMPDIR/charts.html"
grep -q 'vega-chart' "$TMPDIR/charts.html"
grep -q 'External Vega resource blocked' "$TMPDIR/charts.html"
grep -q "'unsafe-eval'" "$TMPDIR/charts.html"
grep -q 'Interactive line chart' "$TMPDIR/charts.static.html"

cat >"$TMPDIR/v3-lite.json" <<'JSON'
{
  "version": 3,
  "t": "Synthetic Fleet Review",
  "themeControl": {
    "light": "report-light",
    "dark": "technical-dark",
    "default": "system"
  },
  "d": [[
    "coverage",
    [["stage", "s"], ["agents", "n"]],
    [["Active", 100], ["Baseline", 64]]
  ]],
  "m": [["Active agents", 100, "n"]],
  "panels": [
    [
      "overview",
      "Overview",
      {
        "s": "Synthetic aggregate summary.",
        "info": "Uses invented aggregate values.",
        "v": [[
          "b",
          0,
          0,
          [1],
          {
            "t": "Synthetic coverage",
            "info": "Rows are invented.",
            "span": "half"
          }
        ]]
      }
    ],
    [
      "records",
      "Records",
      {
        "v": [[
          "r",
          0,
          [0, 1],
          {
            "t": "Synthetic records",
            "info": "Rows are invented.",
            "span": "full"
          }
        ]]
      }
    ]
  ]
}
JSON
python3 - "$TMPDIR/v3-lite.json" "$TMPDIR/v3-full.json" <<'PY'
import json
import sys

source, destination = sys.argv[1:]
with open(source, encoding="utf-8") as handle:
    payload = json.load(handle)
payload["panels"][0][2]["v"][0][0] = "ln"
with open(destination, "w", encoding="utf-8") as handle:
    json.dump(payload, handle, indent=2)
    handle.write("\n")
PY

"$BIN" validate "$TMPDIR/v3-lite.json"
"$BIN" normalize "$TMPDIR/v3-lite.json" "$TMPDIR/v3.normalized.json"
"$BIN" plan "$TMPDIR/v3-lite.json" "$TMPDIR/v3.spec.json"
"$BIN" render html "$TMPDIR/v3-lite.json" "$TMPDIR/v3-lite.html"
"$BIN" render static-html "$TMPDIR/v3-lite.json" "$TMPDIR/v3.static.html"
"$BIN" render vue "$TMPDIR/v3-lite.json" "$TMPDIR/Report.vue"
python3 -m json.tool "$TMPDIR/v3.normalized.json" >/dev/null
python3 -m json.tool "$TMPDIR/v3.spec.json" >/dev/null
grep -q '"version":3' "$TMPDIR/v3-lite.html"
assert_not_contains 'External Vega resource blocked' "$TMPDIR/v3-lite.html"
assert_not_contains "'unsafe-eval'" "$TMPDIR/v3-lite.html"
test "$(wc -c <"$TMPDIR/v3-lite.html")" -lt 250000
grep -q 'class="card report-toc"' "$TMPDIR/v3.static.html"
grep -q 'id="panel-overview"' "$TMPDIR/v3.static.html"
grep -q 'id="panel-records"' "$TMPDIR/v3.static.html"
test "$(grep -c '<details class="methodology-content" open>' "$TMPDIR/v3.static.html")" -eq 3
test "$(grep -c '<footer class="footer">' "$TMPDIR/v3.static.html")" -eq 1
assert_not_contains '<script' "$TMPDIR/v3.static.html"
grep -q 'data-theme="report-light"' "$TMPDIR/v3.static.html"

"$BIN" render html "$TMPDIR/v3-full.json" "$TMPDIR/v3-full.html"
grep -q 'External Vega resource blocked' "$TMPDIR/v3-full.html"
grep -q "'unsafe-eval'" "$TMPDIR/v3-full.html"

V3_SHOWCASE="examples/v3-tabbed-fleet.input.json"
"$BIN" --warnings-as-errors validate "$V3_SHOWCASE"
"$BIN" normalize "$V3_SHOWCASE" "$TMPDIR/v3-showcase.normalized.json"
"$BIN" plan "$V3_SHOWCASE" "$TMPDIR/v3-showcase.spec.json"
"$BIN" render html "$V3_SHOWCASE" "$TMPDIR/v3-showcase.html"
"$BIN" render static-html "$V3_SHOWCASE" "$TMPDIR/v3-showcase.static.html"
python3 - "$TMPDIR/v3-showcase.normalized.json" <<'PY'
import json
from pathlib import Path
import sys

report = json.loads(Path(sys.argv[1]).read_text())
panels = report.get("panels", [])
views = [view for panel in panels for view in panel.get("views", [])]
assert report.get("version") == 3
assert len(panels) == 11
assert len(report.get("metrics", [])) == 4
assert len([view for view in views if view.get("intent") == "precise_records"]) == 5
assert len([view for view in views if view.get("intent") != "precise_records"]) == 16
PY
grep -q 'External Vega resource blocked' "$TMPDIR/v3-showcase.html"
grep -q "'unsafe-eval'" "$TMPDIR/v3-showcase.html"
grep -q 'class="card report-toc"' "$TMPDIR/v3-showcase.static.html"
for panel_id in executive adoption quality latency throughput reliability capacity segments cohorts operations methodology; do
	grep -q "id=\"panel-$panel_id-heading\"" "$TMPDIR/v3-showcase.static.html"
done
test "$(grep -c '<footer class="footer">' "$TMPDIR/v3-showcase.static.html")" -eq 1
test "$(grep -c '<details class="methodology-content" open>' "$TMPDIR/v3-showcase.static.html")" -ge 11
assert_not_contains '<script' "$TMPDIR/v3-showcase.static.html"

VUE_TSC="$ROOT/renderer-vue/node_modules/.bin/vue-tsc"
if [[ ! -x "$VUE_TSC" ]]; then
	echo "missing frozen Vue toolchain; run bun install --frozen-lockfile in renderer-vue" >&2
	exit 1
fi
ln -s "$ROOT/renderer-vue/node_modules" "$TMPDIR/node_modules"
cat >"$TMPDIR/tsconfig.json" <<'JSON'
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "skipLibCheck": true,
    "allowSyntheticDefaultImports": true,
    "esModuleInterop": true,
    "lib": ["ES2022", "DOM", "DOM.Iterable"]
  },
  "include": [
    "Report.vue",
    "agent-ui-renderer/**/*.ts",
    "agent-ui-renderer/**/*.vue"
  ]
}
JSON
(
	cd "$TMPDIR"
	"$VUE_TSC" --noEmit -p tsconfig.json
)

echo "release verification OK"
