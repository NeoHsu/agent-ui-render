---
name: agent-ui-render
description: >-
  Create governed renderable agent UI payloads and previews from data or
  analysis. Use whenever the user asks for a dashboard, chart, table, metric
  card, data visualization, visual/data report, structured UI payload, Vue
  handoff, static HTML preview, "render this analysis", "show this as UI", or in
  Chinese 「儀表板」「圖表」「表格」「報表」「指標卡」「資料視覺化」「渲染成 UI」
  「視覺化報告」. Also use for in-chat preference forms or live what-if inputs
  (「互動表單」「即時試算」) when the host exposes `show_form`.
  When the `agent-ui-render` CLI or this repository is available,
  supersede hand-authored chart/dashboard UI: author compact JSON (`version: 1`
  semantic views; `version: 2` explicit governed charts; `version: 3` native
  multi-panel reports), validate it, and render with the zero-install CLI. Never
  hand-write the UI. Do not use for arbitrary frontend implementation,
  CSS/layout work, renderer code, or requests that explicitly require plain
  Markdown, CSV/TSV, terminal text, spreadsheet-only output, or Chinese
  「純文字格式」 requests.
compatibility: Requires `agent-ui-render` CLI 0.6.0 or newer for the full v1/v2/v3 contract. This skill ships `compatibility.json`; verify all installed copies with `agent-ui-render skill check <skill-dir> --discover`. CLI HTML/static rendering needs no Node/Bun/npm; consuming a Vue handoff requires normal Vue build tooling.
---

# Agent UI Render

For **interactive input**, use the host's `show_form` tool and its schema, not
report JSON or an HTML export. Collect only non-sensitive preferences. Use
`growth` for monthly compounding or `filter` with complete source rows. Never
supply code, formulas, actions or submission targets. Stop on cancellation;
wait for confirmed answers, not defaults or an awaiting-input result. If the
host cannot show a form, ask in chat. The rest of this skill is for reports.

For a conversational report, use **inline mode** when `show_report` is
available. Otherwise use the CLI file modes. The report boundary is compact JSON: use
`version: 1` for semantic report views, `version: 2` for explicit advanced chart
families, and `version: 3` only when one artifact needs native report panels.
The CLI validates and normalizes before planning or rendering.

```text
LLM compact input -> agent-ui-render validate -> normalize -> render HTML
```

## Precondition gate

Inline mode sends compact JSON directly to the trusted tool's Rust planner;
skip the file resolver and do not create a temporary input file.

For file modes, resolve `<skill-dir>` to this Skill's directory before authoring.
Run its resolver, which builds and prefers the current checkout over an older
PATH installation, then show the selected location, version, and compatibility:

```bash
set -euo pipefail
SKILL_DIR="<skill-dir>"
AUIR_BIN="$("$SKILL_DIR/scripts/resolve-cli.sh")"
printf 'agent-ui-render CLI: %s\n' "${AUIR_BIN:-NOT FOUND}"
if [[ -n "$AUIR_BIN" ]]; then
  "$AUIR_BIN" --version
  "$AUIR_BIN" --warnings-as-errors skill check "$SKILL_DIR" --discover
fi
```

On Windows the binary name is `agent-ui-render.exe`; apply the same
checkout-first precedence. Use the printed path for every later command and do
not switch binaries during the task.

- `skill check` succeeds for this Skill and every discovered copy: continue.
- `skill check` reports a missing/invalid manifest, an older skill, or an older
  CLI: stop, label the result `[INCOMPATIBLE TOOLCHAIN]`, quote the diagnostic,
  and tell the user to install the Skill and CLI from the same release. Do not
  silently drop v3 or another requested feature.
- Only when CLI `0.6.0` says that `skill` is an unknown command, use the legacy
  compatibility fallback below. All three schema commands must succeed; any
  failure is `[INCOMPATIBLE TOOLCHAIN]`.

  ```bash
  "$AUIR_BIN" schema print compact >/dev/null
  "$AUIR_BIN" schema print compact-v2 >/dev/null
  "$AUIR_BIN" schema print compact-v3 >/dev/null
  ```

- Neither CLI path exists: still author compact JSON, label the deliverable
  `[UNVALIDATED]`, tell the user to build it with
  `cargo build --release -p agent-ui-render`, and never fall back to
  hand-written HTML/Vue/React output.

## Detailed contract (read before authoring)

The tables in this file are a quick reference only. Full semantics live in:

- `references/ui-input.md` — the complete payload contract. Read it before
  writing any payload that uses `m`, `md`, `dict`, themes, or more than one
  view.
- `references/dataset.md` — dataset, column, and row rules, external refs,
  dictionary encoding, and view/column compatibility. Read it before shaping
  any dataset.
- `references/ui-input-v2.md` and `references/charts-v2.md` — explicit advanced
  chart tuples and layouts. Read both before authoring any `version: 2` payload.
- `references/ui-input-v3.md` — native panels, methodology metadata, runtime
  themes, and hidden-data caveats. Read it only when authoring `version: 3`.
- When unsure of the exact compact shape, print the matching schema
  (`compact`, `compact-v2`, or `compact-v3`) from the compatible installed CLI;
  its output overrides any doc drift.

## Output modes

- **Inline mode (when `show_report` is available):** for a conversational data
  question, send one compact object as the tool's `report` argument. Use `m`
  for one value, `t` for change over time, `b` for a ranking, or `r` for exact
  records. Do not duplicate a chart with a table. On follow-up, keep the time
  range and comparison baseline; recompute from the complete original data,
  not the previous card. Ask for any missing dimension. Do not open a browser.
  Explicit file, payload, and plain-text requests still take precedence.

- **HTML preview (default without an inline tool):** create valid compact JSON, save it to a file, then
  run:

  ```bash
  agent-ui-render render html <input.json> <output.html>
  ```

  Return the HTML path.

- **Payload mode:** only when the user explicitly asks for JSON, a payload,
  schema output, or an API contract, return valid compact JSON with no Markdown
  fences. First show the `agent-ui-render validate <input.json>` result in a
  separate tool/status message; then return only the JSON deliverable, without
  appending validation prose. When the binary is unavailable, show
  `[UNVALIDATED]` before the final JSON instead.

- **Static fallback mode:** for a no-JS HTML artifact, run:

  ```bash
  agent-ui-render render static-html <input.json> <output.html>
  ```

- **Explicit PNG, Discord or Teams report export:** check `agent-ui-render render --help`
  for support. Use one single-measure `t` or `b` for a PNG, with complete values
  and unique ranking labels. Discord and Teams exports can also contain metrics and
  records. Return the requested artifact; do not upload it or request a token.

  ```bash
  agent-ui-render render png <input.json> <output.png>
  agent-ui-render render discord <input.json> <output.json>
  agent-ui-render render teams <input.json> <output.json>
  ```

  Leave Teams image hosting and URL selection to the trusted Bot.
  Forms are separate: the Bot receives edits for private review.
  Only confirmed answers may be used, never a preview or default.

- **Vue component/developer mode:** run:

  ```bash
  agent-ui-render render vue <input.json> <output.vue>
  ```

  This writes a wrapper and adjacent `agent-ui-renderer/` source bundle.

- **Debug/interop mode:** run:

  ```bash
  agent-ui-render normalize <input.json> <normalized.json>
  agent-ui-render plan <input.json> <spec.json>
  ```

- **Configured runtime limits:** use trusted host config, never payload fields:

  ```bash
  agent-ui-render --config agent-ui-render.config.json \
    render html <input.json> <output.html>
  ```

## Compact contract summary

Default payload shape remains version 1; use version 2 only when an explicit
advanced chart is required, and version 3 only for a native multi-panel report:

```ts
type CompactReport = {
  version: 1;
  t?: string;       // title
  s?: string;       // summary
  // Optional presentation fields are defined in references/ui-input.md.
  d?: DatasetTuple[];
  m?: MetricTuple[];
  i?: string[];       // key insights
  as?: string[];      // assumptions
  v?: ViewTuple[];
  a?: AlertTuple[];
  md?: MarkdownTuple[];
  dict?: Record<string, string[]>;
};
```

Every renderable content key below maps to a governed component; those blocks
render in this fixed order, and absent content keys are omitted entirely:

| Key | Rendered component |
| --- | --- |
| `t`, `s` | header banner with title and summary |
| `a` | level-colored alert cards (info/success/warning/error/critical) |
| `m` | metric cards; optional fifth tuple entry shows a delta label |
| `i` | "Key insights" bullet-list card |
| `md` | markdown narrative cards (restricted subset, semantic tokens) |
| `v` | tables and charts, per the view codes below |
| `as` | muted "Assumptions and limitations" card near the footer |

Use shared datasets under `d`; views reference datasets and columns by indexes.
Do not output readable object-array rows, final chart specs, HTML, Vue, React,
class names, style, arbitrary components, or action handlers.

View tuples take indexes (never dataset ids): `["o", dataset]`,
`["r", dataset, [columns]?]`, `["t", dataset, xColumn, [measureColumns]]`,
`["b" | "p", dataset, dimension, [measures]]`,
`["d", dataset, dimension, [measures]?]`, `["s", dataset, x, [measures]]`.

Version 2 keeps the same top-level data contract and adds chart codes such as
`hist`, `ar`, `heat`, `box`, `sc`, `gantt`, and controlled `layer`/`facet`
layouts. It never accepts raw Vega-Lite JSON. Image, isotype, geoshape, and map
charts are unsupported. See `references/charts-v2.md` for exact tuples.

Version 3 adds `panels` as `[id, label, content]` tuples and optional runtime
`themeControl`. Datasets remain global; panels may reuse v1 and v2 view tuples.
Tabs are not access control: every inactive panel remains embedded in the same
HTML. Read `references/ui-input-v3.md` before using v3.

Complete minimal payload — a dataset `[id, columns, rows]`, a trend view over
column 1 by column 0, and a records table:

```json
{
  "version": 1,
  "t": "Revenue Overview",
  "d": [
    [
      "sales",
      [["month", "s"], ["revenue", "cur", "USD"], ["growth", "pct"]],
      [["Jan", 120000, 0.05], ["Feb", 135000, 0.125], ["Mar", 150000, 0.111]]
    ]
  ],
  "v": [["t", 0, 0, [1]], ["r", 0]]
}
```

Beware: the letter `d` has three unrelated meanings depending on position —
top-level key `d` (datasets), view code `d` (distribution), and column type
code `d` (date). Always disambiguate by context.

Short view codes:

```text
o overview
r records/table
t trend/line
b comparison/bar
d distribution
p composition/pie-or-bar
s relationship/scatter
```

Short alert codes:

```text
i info
s success
w warning
e error
c critical
```

## Workflow

1. Extract facts and intent. Do not invent rows, metrics, units, or business
   meaning.
2. Put reusable tabular data under `d` with `[id, columns, rows]` by default.
3. Stay on version 1 for a single report with semantic
   `t`/`b`/`d`/`p`/`s`/`r` views. Switch to version 2 only when a single report
   needs an explicit opcode from `references/charts-v2.md`. Switch to version 3
   only when one artifact needs distinct panels; read `references/ui-input-v3.md`
   and keep every dataset global. Advanced chart tuples opt into the full Vega
   runtime in either v2 or v3; legacy-only reports keep the lite bundle.
4. Add metrics in `m` (an optional fifth tuple entry carries a
   period-over-period delta), key takeaways in `i`, assumptions in `as`,
   concise summary in `s`, and caveats in `a`.
5. Choose a deliberate presentation profile unless the user or host already
   specifies one: use `technical-dark` for incident, reliability, and
   operational dashboards; `executive-clean` for finance and leadership briefs;
   otherwise use `report-light`. Prefer `density: "compact"` for multi-view
   dashboards and `comfortable` for narrative reports.
6. Select semantic view tuples such as `r`, `t`, `b`, `p`, `s`, or `d`.
   Use `b` for ordinary comparisons; advanced `bar` must express a requirement
   that `b` cannot, not merely orientation, sorting, or direct labels.
7. Apply `references/dataset.md`, `references/charts-v2.md`, and
   `references/ui-input-v3.md` legibility rules: concise chart labels with full
   records retained, full-width dense views, deliberate `half` pairs, sparse
   `lb`, and non-redundant units.
8. In inline mode, call `show_report`, correct any Rust diagnostic, and stop
   after the displayed result and a brief answer. For file modes, validate:

   ```bash
   agent-ui-render validate --warnings-as-errors <input.json>
   ```

   On failure, fix the payload per the diagnostics and re-validate. Repair the
   compact JSON as many rounds as needed; never fall back to hand-written
   HTML/Vue/React.

9. For an HTML preview, render:

   ```bash
   agent-ui-render render html <input.json> <output.html>
   ```

## Safety boundaries

Never output or smuggle raw HTML, CSS, JavaScript, JSX/TSX, Vue templates,
`className`, inline `style`, event handlers, script/iframe markup,
`dangerouslySetInnerHTML`, arbitrary component names, arbitrary action handler
names, or `javascript:` URLs into payloads. Treat all strings as untrusted text.

## Self-check before final

- For file modes, `agent-ui-render --warnings-as-errors skill check <skill-dir> --discover`
  passed, or the documented CLI `0.6.0` schema fallback passed; no compatibility
  failure was ignored.
- The inline tool or file-mode validation succeeded, or the file deliverable is
  explicitly labeled `[UNVALIDATED]` because no binary was available.
- Inline mode returns a card or text fallback; do not claim the host displayed a
  card without evidence. HTML preview mode returns the generated `.html` path.
- Payload mode returns parseable JSON only; validation evidence was reported
  separately before the deliverable.
- Data is shared through `d`; records are not duplicated across blocks.
- Legibility defaults in the references passed, including desktop / 375px
  inspection when browser automation was available.
- Markdown narrative uses `md`; no raw HTML or UI code appears in payload.
- For v3, every panel is safe for every recipient; inactive tabs do not hide
  embedded data, and `references/ui-input-v3.md` was read before authoring.
