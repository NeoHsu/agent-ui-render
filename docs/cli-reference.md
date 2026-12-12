# CLI Reference

`agent-ui-render --help` (and each subcommand's `--help`) is the source of
truth; this file is a navigational overview. `scripts/check-cli-docs.sh`, run
by `make check` and CI, fails when a command or global flag documented by
`--help` goes missing from this file.

## Command lifecycle

```text
+------------------------------------+
| agent-ui-render [flags] <command>  |
+-----------------+------------------+
                  |
+--------------------+-----------------------------------------+
| Command            | Output or behavior                      |
+--------------------+-----------------------------------------+
| validate           | compact input validation                |
| normalize          | normalized report JSON                  |
| plan               | canonical ui.spec JSON                  |
| render html        | self-contained browser HTML             |
| render static-html | no-JS HTML fallback                     |
| render png         | one rasterized trend or ranking         |
| render discord     | message JSON and base64 attachments     |
| render teams       | Adaptive Card and separate PNG files    |
| render vue         | Vue wrapper plus handoff source bundle  |
| schema print       | JSON Schema document                    |
| skill check        | Skill/CLI compatibility report          |
| completion         | shell completion script                 |
+--------------------+-----------------------------------------+
```

## Global flags

```bash
-o, --output <human|json>
--warnings-as-errors
--quiet
--pretty
--config <path>
```

Use `--config` for trusted host runtime policy such as limits and theme tokens.
Payloads cannot set those values.

## `validate`

```bash
agent-ui-render validate input.json
```

Validates compact version 1 semantic input, version 2 governed chart input,
or version 3 native multi-panel input.

Machine-readable output:

```bash
agent-ui-render -o json validate input.json
```

Block on warnings:

```bash
agent-ui-render --warnings-as-errors validate input.json
```

## `normalize`

```bash
agent-ui-render normalize input.json normalized.json
agent-ui-render --pretty normalize input.json
```

Outputs a normalized report with `schema: "ui.input.normalized"` and the
same version as the compact input.

## `plan`

```bash
agent-ui-render plan input.json spec.json
```

Outputs a canonical UI spec with `schema: "ui.spec"` and the same version as
the compact input. Its `blocks` array follows the renderer order: alerts,
metrics, insights, markdown, views, then assumptions. Version 3 plans global
blocks plus ordered panel plans with globally deterministic block IDs.

## `render html`

```bash
agent-ui-render render html input.json report.html
```

Writes a self-contained HTML file with embedded CSS, normalized payload, and the
Vue client renderer. Version 3 uses accessible tabs/mobile selection and mounts
only active panel content; every panel's data still remains embedded.

## `render static-html`

```bash
agent-ui-render render static-html input.json report.static.html
```

Writes a no-JS static HTML fallback. Version 3 expands every panel with a table
of contents, open methodology, and exactly one report footer.

## `render png`

```bash
agent-ui-render render png examples/revenue-overview.input.json trend.png
agent-ui-render render png examples/revenue-overview.input.json bars.png --view 2 --theme dark --width 912
```

Select a one-based `--view` (default 1), counting **all** global views then
panel views in source order, not metrics or block IDs. Pass `-` as the input
for stdin or as the required output for binary stdout. File writes are atomic.
`--theme light|dark` (default light) and `--width 320..1024` (default 912 px)
apply to PNG, Discord and Teams output. Height follows the chart, at most 1024 px.
These are fixed palettes, not the HTML theme tokens or v3 theme control.

Only semantic `t` and `b` with one numeric measure are drawn. Trends preserve
row order, sampling at most 24 positions including endpoints and bucket
extrema. Rankings require unique labels, sort the entire source descending,
show up to ten and use a common zero axis scaled to the full domain. Long
labels may be ellipsized. A `~` prefix marks approximate numeric labels;
geometry is computed from the original values. Missing values, oversized amounts, unavailable
fonts and unsupported views fail rather than generating a misleading image.
Use a local outline font such as DejaVu Sans for Latin or Noto Sans CJK TC
for Traditional Chinese. No fonts are downloaded or distributed. Font choice
can change pixels between machines; complex script shaping is not supported.

## `render discord`

```bash
agent-ui-render render discord examples/revenue-overview.input.json message.json --theme dark
agent-ui-render render discord examples/revenue-overview.input.json
```

Omit the output path for JSON stdout. Produces `{payload_json, files}` for a
Bot, **not** a webhook request. The message uses standard embeds, not the
Components V2 flag. `files[i]` has `id`, `filename`, `content_type` and
`base64`; decode the bytes for multipart `files[i]`. The matching embed uses
`attachment://chart-i.png`. Nothing is sent or hosted. The preview includes
at most five blocks plus a header; unsupported charts fall back to labeled
source rows. See [Discord integration](../integrations/discord/README.md)
for the separate private form protocol and transport responsibilities.

## `render teams`

```bash
agent-ui-render render teams examples/revenue-overview.input.json teams.json --theme dark --width 912
agent-ui-render render teams examples/revenue-overview.input.json
```

Omit the output for JSON stdout; use `-` for stdin. Send only `attachment`
from `{attachment, files}` as a Teams Bot attachment. The 1.5 Adaptive Card
contains no external URLs for images. It uses native tables and text summaries
for up to five blocks, with the same source-row fallback as Discord. An
approved Bot can pair a `files[i].slot` with its summary element's `id` and
supply a direct HTTPS image URL separately. No images are hosted or sent.
See the [Teams adapter](../integrations/teams/README.md) for trusted URL
binding, size limits and the separate private form protocol.

## `render vue`

```bash
agent-ui-render render vue input.json Report.vue
agent-ui-render render vue input.json Report.vue --force
```

Writes a Vue SFC wrapper and adjacent `agent-ui-renderer/` handoff source
bundle. Existing managed bundles are replaced transactionally and concurrent
writers are serialized with a persistent sibling `.agent-ui-renderer.lock` file.
An unmanaged `agent-ui-renderer` path is preserved unless `--force` is explicit.

```text
+-----------------------+----------------------------------+
| Output path           | Purpose                          |
+-----------------------+----------------------------------+
| Report.vue            | wrapper with normalized payload  |
| .agent-ui-renderer.lock | cross-process handoff lock      |
| agent-ui-renderer/    | adjacent renderer source bundle  |
|   AgentUiRenderer.vue | root renderer component          |
|   components/**       | renderer child components        |
|   agent-ui.css        | renderer styles and tokens       |
|   *.ts                | chart, format, markdown, types   |
+-----------------------+----------------------------------+
```

## `skill check`

```bash
agent-ui-render skill check /path/to/agent-ui-render
agent-ui-render skill check --discover
agent-ui-render --output json skill check --discover
agent-ui-render --warnings-as-errors skill check /path/to/agent-ui-render --discover
```

Reads `SKILL.md` and the bounded, non-executable `compatibility.json` manifest
from the supplied Skill directory. With `--discover`, it also checks
`AGENT_UI_RENDER_SKILL_DIR`, bounded current-directory ancestors, and common
user-level agent Skill paths without recursively scanning the home directory.
The report deduplicates symlinks and compares semantic versions, required
compact input versions, and bundled schema capabilities with the running CLI.

- Exit `0`: compatible. A newer CLI may still emit `status: skill-outdated` as
  a warning so the Skill can be reinstalled before agents miss new features.
- Exit `1`: incompatible, malformed, missing manifest, or no discovered Skill.
- Exit `3`: otherwise-compatible warning promoted by `--warnings-as-errors`.

Use `--warnings-as-errors` in agent preconditions and CI so an outdated Skill is
blocking rather than silently accepted. The check is fully offline and does not
query GitHub for a newer release.

## `schema print`

```bash
agent-ui-render schema print compact
agent-ui-render schema print compact-v2
agent-ui-render schema print compact-v3
agent-ui-render schema print normalized
agent-ui-render schema print normalized-v2
agent-ui-render schema print normalized-v3
agent-ui-render schema print spec
agent-ui-render schema print spec-v2
agent-ui-render schema print spec-v3
agent-ui-render schema print config
agent-ui-render schema print skill-compatibility
```

## `completion`

```bash
agent-ui-render completion bash
agent-ui-render completion zsh
agent-ui-render completion fish
agent-ui-render completion powershell
agent-ui-render completion elvish
```

## Config

```bash
agent-ui-render --config agent-ui-render.config.json validate input.json
```

Config files override built-in runtime limits, including `maxPanels`, and may
provide trusted host theme color tokens. Limits and theme tokens are host/runtime
policy and are never read from the untrusted input payload. Non-empty
`themeTokens` conflict with v3 runtime `themeControl`; validation rejects the
combination instead of selecting an ambiguous palette.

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
    "muted": "#cbd5e1",
    "primary": "#8b5cf6",
    "accent": "#f59e0b",
    "series1": "#8b5cf6",
    "series2": "#06b6d4"
  }
}
```

`documentLanguage` must be a safe BCP-47 language tag and defaults to `en`.
It controls the `lang` attribute on generated rich and static HTML documents.

`themeTokens` are emitted after the bundled renderer CSS for `render html`,
`render static-html`, and `render vue`. Values must be safe CSS color literals:
hex colors, common CSS color functions like `rgb(...)`/`oklch(...)`,
`transparent`, or `currentColor`.

Available limit keys:

```text
maxInputBytes
maxDatasets
maxDictionaries
maxDictionaryEntries
maxColumnsPerDataset
maxRowsPerDataset
maxCellsPerDataset
maxTotalRows
maxTotalCells
maxMetrics
maxViews
maxAlerts
maxMarkdownSections
maxStringChars
maxMarkdownSectionChars
maxTotalMarkdownChars
maxFindings
warnOutputHtmlBytes
maxOutputHtmlBytes
```

Available theme token keys:

```text
page
bg
surface
surfaceMuted
surfaceStrong
border
borderSoft
text
muted
subtle
primary
accent
info
success
error
codeBg
codeFg
codeBorder
preBg
preFg
preBorder
chartBg
chartBorder
chartAxis
series1
series2
series3
series4
series5
series6
criticalBg
criticalSoft
criticalBorder
criticalFg
errorBg
errorSoft
errorBorder
errorFg
warningBg
warningBorder
warningFg
successBg
successBorder
successFg
infoBg
infoBorder
infoFg
```

## Exit codes

| Code | Meaning |
| ---: | --- |
| 0 | Success |
| 1 | Validation or runtime error |
| 2 | CLI usage error |
| 3 | Warning treated as error |
| 4 | IO error |

A closed stdout consumer (for example, `agent-ui-render ... | head`) is treated
as a successful early stop rather than an IO failure. Human-readable diagnostics
escape terminal control and bidirectional override characters; JSON mode retains
structured machine-readable output.
