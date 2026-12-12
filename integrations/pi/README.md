# Inline reports and forms in Pi

The optional extension renders `show_report` in the tool's **transcript row**
and `show_form` in the **current editor slot**. It uses the matching Rust CLI
through stdin without a shell, browser, second terminal or MCP server.

## Try it

From the repository root, build the matching CLI. Older installations may
report the same version but lack the private form validator.

```sh
cargo build --locked -p agent-ui-render
PATH="${CARGO_TARGET_DIR:-$PWD/target}/debug:$PATH" pi -e ./integrations/pi/index.ts
```

Replace `pi` with `pi-standalone` if preferred. If this extension is already
installed locally, omit `-e ./integrations/pi/index.ts`. Restart with the
correct `PATH` after changing binaries; `/reload` does not change the parent
environment.

Pi supplies the extension's runtime packages. Readers need no Bun install,
Vue, Ink or second copy of Pi. To enable it for future sessions in this trusted checkout,
use `pi install --local ./integrations/pi`, then `/reload`. No global setup is
required. Keep `integrations/shared/` next to `integrations/pi/`; Pi and
[MCP Apps](../mcp-apps/README.md) share the planner, snapshots and form logic
without requiring each other's runtime dependencies.

Try these prompts in **one session**, using the synthetic
[`examples/pi-quarter-sales.csv`](../../examples/pi-quarter-sales.csv):

1. “Using `examples/pi-quarter-sales.csv`, how did monthly sales change?”
   Expect a connected terminal line with January USD 100,000, February 120,000
   and March 140,000, not a table with a trend glyph above it.
2. “Rank the products by contribution to the January-to-March change.”
   Expect horizontal bars: 雲端 +35,000; 服務 +7,000; 配件 +3,000 to the right
   of zero; 桌面 −5,000 USD to the left.
3. “Show the top three with their January and March amounts.”
   Expect a three-row table with both months, **not** another trend chart.

The agent reads and computes from the original source. The tool displays those
facts; it does not query files or decide that an authored KPI is correct. Keep
period, units and filters explicit. If a requested dimension does not exist,
ask for data rather than inferring it from earlier preview rows.

## Try a keyboard form

Ask: 「用 show_form 做月營收試算。起始 140000 USD，月成長率用 −20% 到 30%
的滑桿，預設 10%，期間選 3、6、12 個月，預設 6。用 growth 即時預覽。」

- `Tab` / `Shift+Tab` move between controls. `Enter` advances; advancing past
  the last field opens review. Arrows change the slider or choice; `Space`
  toggles, `Backspace` clears choices. Type dates as `YYYY-MM-DD` or two
  space-separated dates. `Ctrl+J` inserts a newline in a multiline field.
- Change the rate to 11%: the six-month result should change from 248,018.54
  to 261,858.04 USD without calling the model. `Ctrl+R` resets all answers.
- `Ctrl+S` reviews the **exact** text to return. Use `↑` / `↓` to scroll,
  `Tab` to edit, or `y` to confirm. `Esc` cancels without submitting. Only a
  confirmed review is sent back as the tool result, not as a second user turn.
  Expand it with `Ctrl+O`. Replaying the result does not reopen the editor.
- Print, JSON and RPC get a text prompt, not a completed form. Do not use
  secrets: Pi can retain definition inputs and confirmed results in history.
  See the [shared contract](../mcp-apps/README.md#form-contract) for all eleven
  fields, fixed previews and limits.

## Report display contract

- Prefer one view per call. Compact v1 `t` (trend), `b` (comparison), `r`
  (records), and `m` (literal metrics) are enough for the three prompts.
  A numeric single-series trend connects observations in input order, with
  exact endpoint labels; up to three observations are all labelled. Longer
  series keep endpoints and bucket extrema (at most 24 vertices). A one-measure
  comparison with distinct category keys ranks **all** numeric rows before
  clipping. Signed bars share one zero axis and a scale based on the entire
  series. Supply already aggregated categories.
- Tables respect the planned column projection and order. Unhandled charts
  (including advanced Vega charts) explicitly show source rows, **not** the
  computed chart result. Panels are labelled; this is not a full dashboard.
- Collapsed: up to 3 blocks. Trends show a line, rankings show up to 5 bars,
  records show up to 3 rows. Expand tool output (default `Ctrl+O`) for up to
  5 blocks, 10 bars or rows, and 4 columns; trend source rows are available
  here too. Count notices mark clipped previews. Narrow tables and cells
  containing backticks, pipes or backslashes use literal labelled text.
- Each result keeps its own bounded snapshot in `details`. Revisiting a session
  with the extension loaded does not rerun the planner. Older snapshots without
  chart geometry stay readable in their original layout. After `/reload`, ask
  the same question to get a new chart. Print/RPC/model context
  receive a fact-bearing text summary capped at 2,000 characters. **Both the
  original tool arguments and results are part of Pi session history**; redact
  the inputs before calling, not just the columns visible in a card.
- No file paths or host config in tool arguments. Input is limited to 256 KiB,
  planning to 10 seconds, and each captured output stream to 4 MiB. Rust
  warnings and errors fail the call and reach Pi as bounded diagnostics. Ask
  for an HTML export through the existing CLI only when a reader wants a file.

Run `make pi-test` to exercise the adapter against this checkout's Rust CLI
without Pi credentials or a model call. This includes the three-turn fixture,
invalid inputs, unsupported charts and clipped previews. `make pi-host-test`
additionally installs pinned **development-only** dependencies, type-checks the
extension, and exercises both tools with Pi's real components at 24, 32, 60
and 100 columns. This includes report replay, editing, invalid answers, local
previews, review, cancellation and non-interactive fallback.

Manual acceptance: ask the three prompts above, press `Ctrl+O`, then reopen the
session. The first two collapsed answers must have no table border; the third
must show exact amounts. Ask for revenue by region: the CSV has no region
column, so the agent should request regional data instead of drawing a card.

## Scope

This implementation answers the Pi conversation use case. It does not replace
prior messages, synthesize unknown facts, or change the HTML exporter. The
MCP Apps adapter is separate; Pi itself does not require a server.
