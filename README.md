# agent-ui-render

`agent-ui-render` is a native CLI for agent-authored UI previews. Coding agents
write compact, governed JSON; the CLI validates, normalizes, plans, and renders
that data into browser-openable HTML, no-JS static HTML, or a Vue handoff bundle.

The runtime is Rust. The visual renderer is authored in Vue during development
and embedded into the release binary, so installed users do **not** need Node,
Bun, npm, Vue, or `node_modules`.

## What this project is for

- Give coding agents a small, safe UI output contract instead of asking them to
  hand-write HTML, CSS, Vue, React, or JavaScript.
- Convert compact model-authored `version: 1` semantic reports, `version: 2`
  advanced chart payloads, and `version: 3` native multi-panel reports into
  validated runtime data before anything is rendered.
- Produce portable preview artifacts for reports, tables, metric cards, charts,
  alerts, and markdown narrative.
- Keep release artifacts as single native binaries plus installer scripts.

## Why compact data instead of direct HTML?

Anthropic's [Using Claude Code: The unreasonable effectiveness of
HTML][claude-html] makes a point this project agrees with: HTML is a useful
artifact boundary for agent work because it is portable, inspectable, and
immediately useful in a
browser.

`agent-ui-render` optimizes a different part of that workflow. Having an LLM
agent directly author full HTML, CSS, and JavaScript is expressive, but for
report-like UIs it spends expensive output tokens on repeated tags, styles,
boilerplate, and layout code. Output tokens are also typically priced higher than
input tokens, so repeating UI markup is a poor place to spend model budget when
the underlying result is mostly data plus visual intent.

This project keeps the useful HTML artifact, but moves verbose rendering into a
tool:

```text
+----------------------------+       compact data       +------------------+
| LLM agent                  | -----------------------> | agent-ui-render  |
| facts + visual intent      |                          | validate/render  |
+----------------------------+                          +--------+---------+
                                                                  |
                                                                  v
                                                        +------------------+
                                                        | HTML artifact    |
                                                        | browser-ready    |
                                                        +------------------+
```

The model emits a compact dataset-oriented payload; the trusted CLI expands it
into validated runtime data and renders the HTML. That reduces output-token
usage, centralizes rendering and safety rules, and gives agents a smaller,
repeatable contract for charts, tables, metrics, alerts, and markdown narrative.

## Measured token and cost efficiency

The historical v0.1 baseline benchmark used `claude-sonnet-5` at medium effort
across 10 report cases, with three repetitions per configuration: 30 direct-HTML
runs and 30 `agent-ui-render` runs. Both configurations produced 30/30 artifacts
that passed the same fact-preservation, structure, and headless-browser checks.
The exact project commit was `ca173c9`; treat these numbers as a reproducible
baseline rather than a fresh measurement of the current renderer and Skill.

![Mean Claude token composition per accepted artifact][benchmark-token-mix]

The compact payload reduced mean model output from 5,184 to 344 tokens, a
**93.4% reduction** (95% CI: 92.4% to 94.2%). The full Skill and reference
context increased effective input tokens, so raw input-plus-output volume rose
37.1%. This project therefore claims lower **model output**, not lower total
context volume.

![Output-token savings by report complexity][benchmark-complexity]

Actual measured API cost fell from $0.0817 to $0.0098 per accepted artifact,
an **88.0% reduction** (95% CI: 85.3% to 89.9%). These costs include prompt
caching and the single repair call required by each configuration.

![Mean measured API cost per accepted artifact][benchmark-cost]

The benchmark also reduced mean model duration from 37.25 seconds to 3.82
seconds. See the [formal benchmark report][benchmark-report] and
[machine-readable summary][benchmark-summary] for the complete method, caveats,
confidence intervals, and reproducible harness. Fresh runs can publish sanitized
aggregate evidence with `benchmarks/token-ab/run.py --publish-dir <directory>`;
see the harness README for the required explicit spend envelope.

## Theme showcase

The same compact payload can render as different host-selected themes without
asking the agent to rewrite the UI.

| Report Light | Executive Clean | Technical Dark |
| --- | --- | --- |
| ![Report Light][shot-light] | ![Executive Clean][shot-clean] | ![Technical Dark][shot-dark] |

The showcase payload lives at
`docs/assets/screenshots/markdown-brief.input.json`; regenerate all three shots
from the same source and renderer commit with `make showcase-screenshots`.

Compact v3 renders accessible desktop tabs and a labelled mobile section
selector while keeping the report in one offline file:

![Synthetic compact v3 tabbed report][shot-v3]

The fully synthetic 11-panel payload is
`examples/v3-tabbed-fleet.input.json`. Render it with
`agent-ui-render render html examples/v3-tabbed-fleet.input.json report.html`.
Regenerate its light, dark, and mobile captures with
`make v3-showcase-screenshots`.

## Install

### Installer script

```bash
base="https://github.com/NeoHsu/agent-ui-render/releases/latest/download"
curl --proto '=https' --tlsv1.2 -LsSf \
  "$base/agent-ui-render-installer.sh" | sh
```

### Windows PowerShell

```powershell
$base = "https://github.com/NeoHsu/agent-ui-render/releases/latest/download"
irm "$base/agent-ui-render-installer.ps1" | iex
```

### Direct release downloads

| Platform | Asset |
| --- | --- |
| Apple Silicon macOS | `agent-ui-render-aarch64-apple-darwin.tar.xz` |
| Intel macOS | `agent-ui-render-x86_64-apple-darwin.tar.xz` |
| ARM64 Linux | `agent-ui-render-aarch64-unknown-linux-gnu.tar.xz` |
| x64 Linux | `agent-ui-render-x86_64-unknown-linux-gnu.tar.xz` |
| x64 Windows | `agent-ui-render-x86_64-pc-windows-msvc.zip` |

Each archive contains the prebuilt `agent-ui-render` executable plus release
metadata. Checksums are published next to the release assets, and each platform
archive has GitHub build-provenance attestation. Verify a download before use:

```bash
gh attestation verify <archive> --repo NeoHsu/agent-ui-render
```

### mise

```bash
mise use -g github:NeoHsu/agent-ui-render
```

In `mise.toml`:

```toml
[tools]
"github:NeoHsu/agent-ui-render" = "latest"
```

### From source

From the published repository:

```bash
cargo install --git https://github.com/NeoHsu/agent-ui-render agent-ui-render
```

From a local checkout:

```bash
mise install
make setup
make generate
cargo install --path crates/agent-ui-render-cli
```

Verify the install:

```bash
agent-ui-render --version
agent-ui-render --help
```

## Agent Skill

Install the bundled AI agent skill so coding agents know how to author compact
Agent UI payloads instead of hand-writing HTML, CSS, JavaScript, or arbitrary UI
components.

From the published repository:

```bash
npx skills add NeoHsu/agent-ui-render --skill agent-ui-render
```

From a local checkout of this repo:

```bash
npx skills add . --skill agent-ui-render
```

For non-interactive setup across all supported agents, add `--agent '*' -y`:

```bash
npx skills add . --skill agent-ui-render --agent '*' -y
```

Use `--copy` if you want the installed skill to be a standalone copy instead of
a symlink back to the repo checkout:

```bash
npx skills add . --skill agent-ui-render --copy
```

The CLI install gives agents a renderer; the skill install gives agents the
payload contract and safety rules. Keep them from the same release and verify
the installed pair using the Skill directory reported by the installer:

```bash
agent-ui-render --warnings-as-errors skill check --discover
```

For a local checkout, the equivalent check is:

```bash
agent-ui-render --warnings-as-errors skill check skills/agent-ui-render --discover
```

The machine-readable `skills/agent-ui-render/compatibility.json` records the
Skill version, minimum/recommended CLI versions, input versions, and required
schemas. A missing manifest identifies a legacy Skill; a newer CLI reports an
older Skill before its capabilities are silently missed. This is an offline
pairing check, not a network update check: two equally old installations cannot
know that a newer GitHub release exists. Discovery is bounded to explicit,
`AGENT_UI_RENDER_SKILL_DIR`, project, and common user-level Skill paths; it never
recursively scans the home directory.

## Inline reports and forms in Pi

Build this checkout's CLI for form validation. Start Pi or `pi-standalone`
with the optional extension (omit `-e` and its path if already installed):

```bash
cargo build --locked -p agent-ui-render
PATH="${CARGO_TARGET_DIR:-$PWD/target}/debug:$PATH" pi -e ./integrations/pi/index.ts
```

Ask “Using `examples/pi-quarter-sales.csv`, how did monthly revenue change?”
The `show_report` tool draws the answer in the conversation. Follow up with
“Rank products by January-to-March revenue change” and “Show the top three
with their January and March values.” No browser or export is required.

Ask for a forecast with a growth slider. `show_form` accepts keyboard input
and updates the result locally. Use `Ctrl+S` to review, `y` to return the
reviewed text to the agent, or `Esc` to cancel. See [Pi controls and limits](integrations/pi/README.md).

## PNG export, Discord and Microsoft Teams Bots

```bash
cargo build --locked -p agent-ui-render
./target/debug/agent-ui-render render png examples/revenue-overview.input.json trend.png
./target/debug/agent-ui-render render discord examples/revenue-overview.input.json message.json --theme dark
./target/debug/agent-ui-render render teams examples/revenue-overview.input.json teams.json
```

Generate a single trend or signed ranking without a browser. The Discord
command packages native metric and record embeds with PNG attachments for
**your existing Bot**; it does not post anything. Install a local font such
as Noto Sans CJK TC for Chinese charts. See [image options](docs/cli-reference.md#render-png).

The [Discord form adapter](integrations/discord/README.md) turns the shared
form contract into buttons and paged modals. The Bot receives entries and
calculates privately, without an LLM. Only an explicit confirmation yields
text for AI. `make discord-test` exercises synthetic events locally, not a
live Discord client. No account, tunnel or Bot token is required.

The [Teams adapter](integrations/teams/README.md) produces Adaptive Cards with
native tables, metrics and readable chart summaries. Only the trusted Bot can
opt into direct HTTPS images for the separate PNGs. Forms use user-specific
`Action.Execute` responses; drafts and previews must never be posted to the
channel. `make teams-test` runs a local fixture, not a live Teams client.

## Other MCP clients and Vue hosts

Use [MCP Apps over stdio or HTTP](integrations/mcp-apps/README.md) to expose
both tools without a ChatGPT account. For a local client, run `make mcp-setup`
then `bun integrations/mcp-apps/config.ts desktop` (or `codex`). For VS Code,
choose `copilot` for native Copilot settings or `vscode` for editor-managed
Local sessions. Regenerate older `PATH`-only entries to pin the matching CLI.
These commands print settings for manual review. Tool access, embedded cards and
sending text to chat are separate capabilities; a text-only host can still
ask for missing answers. A host may just fill the chat input: check it and
confirm the send there. No public URL is needed for local stdio. See the
[account-free desktop test](integrations/mcp-apps/README.md#verify-without-an-account).

Vue developers can embed [AgentForm](renderer-vue/interactive/README.md) in a
trusted app. It is separate from the offline report renderers and Vue handoff.

## Inline reports and forms in ChatGPT

The optional [ChatGPT MCP adapter](integrations/chatgpt/README.md) uses the same
Rust planner as Pi. Run `make chatgpt-serve` with Rust and Bun installed. This
starts two read-only tools, `show_report` and `show_form`, and a sandboxed
widget. It does **not** publish a server or connect a ChatGPT account. Use an approved Secure
MCP Tunnel or HTTPS gateway to connect it, then upload the sample CSV in chat.
Ask for a trend, a ranking, then exact values; the widget uses an interactive
line, signed bars and a table respectively. No file export is required.

Ask for a monthly forecast with a growth slider or a travel preference form.
Changes stay in the card until you review and send a message back to chat.
See [form examples and limits](integrations/mcp-apps/README.md#try-interactive-forms)
for local calculations, filtering, and the manual fallback.

## Quick render

Create a compact input file:

```bash
cat > /tmp/revenue.input.json <<'JSON'
{
  "version": 1,
  "t": "Revenue Overview",
  "d": [
    [
      "sales",
      [["month", "s"], ["revenue", "cur", "USD"]],
      [["Jan", 120000], ["Feb", 135000]]
    ]
  ],
  "v": [["t", 0, 0, [1]], ["r", 0]]
}
JSON
```

Validate and render it:

```bash
agent-ui-render validate /tmp/revenue.input.json
agent-ui-render render html /tmp/revenue.input.json /tmp/revenue.html
agent-ui-render render static-html /tmp/revenue.input.json /tmp/revenue.static.html
```

Open `/tmp/revenue.html` in a browser.

## Runtime flow

```text
+------------------------------+
| Compact payload (v1/v2/v3)   |
+---------------+--------------+
                |
                v
+------------------------------+
| agent-ui-render validate     |
| - structure and references   |
| - unsafe content and limits  |
+---------------+--------------+
                |
                v
+------------------------------+
| Normalize to domain::Report  |
+---------------+--------------+
                |
        +-------+-------+----------------+
        |               |                |
        v               v                v
+---------------+ +-------------+ +----------------+
| plan ui.spec  | | render html | | render vue     |
| JSON          | | or static   | | handoff bundle |
+---------------+ +-------------+ +----------------+
```

## Compact input shape

```json
{
  "version": 1,
  "t": "Revenue Overview",
  "d": [["sales", [["month", "s"], ["revenue", "cur", "USD"]], [["Jan", 120000]]]],
  "v": [["t", 0, 0, [1]], ["r", 0]]
}
```

The compact wire format uses dataset indexes and short view/alert codes to keep
LLM output small. Compact code mappings live in `wire::compact`; `normalize`
expands them into the clean `domain::Report` model with
`schema: "ui.input.normalized"` with the matching input version before planning
or rendering. Version 2 adds governed chart opcodes backed internally by
Vega-Lite. Version 3 adds governed report panels, methodology metadata, and an
optional runtime light/dark control while reusing global datasets and existing
view tuples. Raw Vega-Lite specs, images, isotypes, and maps are not accepted.
Tabs organize content but are not access control: hidden panel data remains in
the same single-file artifact. See `docs/tabbed-reports-v3.md`.

## CLI surface

```bash
agent-ui-render validate <input.json>
agent-ui-render normalize <input.json> [output.json]
agent-ui-render plan <input.json> [output.json]
agent-ui-render render html <input.json> <output.html>
agent-ui-render render static-html <input.json> <output.html>
agent-ui-render render png <input.json> <output.png> [--view 1] [--theme light|dark] [--width 912]
agent-ui-render render discord <input.json> [output.json] [--theme light|dark] [--width 912]
agent-ui-render render teams <input.json> [output.json] [--theme light|dark] [--width 912]
agent-ui-render render vue <input.json> <output.vue>
agent-ui-render skill check [<skill-dir>] [--discover]
agent-ui-render schema print \
  <compact|compact-v2|compact-v3|normalized|normalized-v2|normalized-v3|spec|spec-v2|spec-v3|config|skill-compatibility>
agent-ui-render completion <shell>
```

Global flags:

```bash
-o, --output <human|json>
--warnings-as-errors
--quiet
--pretty
--config <path>
```

## Configurable limits and theme colors

Use an explicit config file to override runtime guardrails and trusted host color
tokens:

```bash
agent-ui-render --config agent-ui-render.config.json render html input.json report.html
```

```json
{
  "documentLanguage": "en",
  "limits": {
    "maxInputBytes": 5242880,
    "maxRowsPerDataset": 2000,
    "maxCellsPerDataset": 100000,
    "maxTotalRows": 20000,
    "maxTotalCells": 250000,
    "maxFindings": 200,
    "warnOutputHtmlBytes": 5242880,
    "maxOutputHtmlBytes": 10485760
  },
  "themeTokens": {
    "page": "#0b1220",
    "bg": "#111827",
    "surface": "#1f2937",
    "text": "#f9fafb",
    "primary": "#8b5cf6",
    "series1": "#8b5cf6",
    "series2": "#06b6d4"
  }
}
```

Limits and theme tokens are host/runtime policy and are never read from the
untrusted payload. Theme tokens map to `--agent-*` CSS custom properties and are
validated as safe CSS color literals before render output is written.

## Development from source

```bash
make setup      # recreate renderer dependencies from the frozen lockfile
make generate   # build full/lite renderer JS plus shared CSS
make generated-check # reject generated asset drift from the index
make version-check   # verify release-coupled versions agree
make test       # run renderer and Rust tests
make coverage        # enforce Rust and Vue coverage thresholds
make security-check  # scan secrets, dependency policy, and advisories
make msrv            # check all Rust targets with Rust 1.91
make workflow-check  # validate workflow syntax and Action pins
make workflow-security-check # audit workflows with zizmor
make performance-check # enforce renderer raw/gzip budgets
make dist-smoke-check  # self-test archive/installer verification
make dev              # run the CLI help from source
make check            # run release-quality checks
```

Build/runtime architecture:

```text
+--------------------------+     bun + Vite      +---------------------------+
| renderer-vue/src         | ------------------> | generated/               |
| Vue + CSS + TS sources   |                     | renderer-lite.js (v1 or  |
|                          |                     | legacy-only v3)          |
+--------------------------+                     | renderer.js (v2/v3 Vega) |
                                                 | renderer.css             |
                                                 +-------------+-------------+
                                                               |
                                                               | include_str!
                                                               v
                                                  +-------------------------+
                                                  | agent-ui-render binary  |
                                                  | selects smallest bundle |
                                                  +-------------------------+
```

## Documentation map

- `CONTRIBUTING.md` - contributor setup, architecture boundaries, and PR gates.
- `CHANGELOG.md` - release history and current Unreleased changes.
- `docs/usage.md` - consumer workflow for creating, validating, and rendering
  compact payloads.
- `docs/agent-reference.md` - task routing for coding agents using or modifying
  this repository.
- `docs/development.md` - maintainer setup, change maps, and verification.
- `docs/troubleshooting.md` - common failures and recovery steps.
- `docs/architecture.md` - runtime, build-time, and source-of-truth model.
- `docs/cli-reference.md` - command reference and exit codes.
- `docs/compatibility.md` - versioning and contract-change policy.
- `docs/charts-v2.md` - governed advanced chart coverage and v2 behavior.
- `docs/tabbed-reports-v3.md` - native panels, navigation, runtime themes,
  static output, compatibility, and hidden-data guidance.
- `docs/components.md` - component catalog and presentation style reference.
- `SECURITY.md` - private vulnerability reporting and release verification.
- `CODE_OF_CONDUCT.md` - contributor community standards and enforcement.
- `docs/security-model.md` - trust boundaries and unsafe-content rules.
- `docs/renderer-development.md` - Vue renderer development and handoff bundle.
- `docs/release.md` - release process and cargo-dist publishing flow.
- `skills/agent-ui-render/references/ui-input.md` - compact payload contract.
- `skills/agent-ui-render/references/dataset.md` - dataset tuple rules.
- `schemas/v1/*.schema.json`, `schemas/v2/*.schema.json`,
  `schemas/v3/*.schema.json`, and `schemas/config.schema.json` - JSON Schema
  mirrors for integration checks.

[claude-html]: https://claude.com/blog/using-claude-code-the-unreasonable-effectiveness-of-html
[benchmark-report]: benchmarks/token-ab/results/formal-sonnet-5.md
[benchmark-summary]: benchmarks/token-ab/results/formal-sonnet-5.summary.json
[benchmark-token-mix]: docs/assets/benchmarks/token-composition.svg
[benchmark-complexity]: docs/assets/benchmarks/output-savings-by-complexity.svg
[benchmark-cost]: docs/assets/benchmarks/api-cost.svg
[shot-light]: docs/assets/screenshots/markdown-brief-report-light.png
[shot-clean]: docs/assets/screenshots/markdown-brief-executive-clean.png
[shot-dark]: docs/assets/screenshots/markdown-brief-technical-dark.png
[shot-v3]: docs/assets/screenshots/v3-tabbed-fleet-light.png
