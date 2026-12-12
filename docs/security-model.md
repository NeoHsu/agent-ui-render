# Security Model

`agent-ui-render` treats all payload strings as untrusted data.

## Trust boundaries

```text
UNTRUSTED INPUT                                TRUSTED RUNTIME

+-------------------------+       +----------------------------------+
| Model/tool/user compact |       | CLI binary                       |
| JSON payload            |       | bundled assets, schemas, config  |
+------------+------------+       +----------------+-----------------+
             |                                     |
             v                                     v
+-------------------------+       +----------------------------------+
| Parse + validate        | <---- | Host policy                      |
| unsafe-content checks   |       | limits and safe color tokens     |
+------------+------------+       +----------------------------------+
             |
     +-------+--------+
     | reject invalid |
     | or unsafe data |
     +-------+--------+
             |
             v
+-------------------------+
| Normalized report data  |
+------------+------------+
             |
      +------+------+
      |             |
      v             v
+-------------+ +------------------------+
| Plan ui.spec | | Render escaped output |
+-------------+ +------------------------+
```

- Untrusted: compact JSON payloads produced by models or tools.
- Trusted: CLI binary, bundled renderer assets, schemas, and optional host config.
- Host config controls runtime limits and optional renderer theme color tokens;
  payloads cannot raise their own limits or provide CSS.

## What is allowed

Payloads may contain structured data, primitive table cells, metrics, alerts,
governed v3 panel tuples and view layout metadata, and safe markdown text.
Markdown is parsed as a small allowlist subset:

- headings `#` through `###`
- paragraphs, blockquotes, unordered and ordered lists
- fenced code blocks
- emphasis/strong/inline code
- safe links: `https://`, `http://`, `mailto:`, `/path`, and `#anchor`;
  protocol-relative URLs, whitespace, and control characters are rejected
- semantic tokens like `{warning: pending}`

## What is blocked

```text
+-------------------------------+--------------------+
| Payload content               | Decision           |
+-------------------------------+--------------------+
| raw HTML, SVG, iframe, script | reject             |
| style tags or inline CSS      | reject             |
| JavaScript URLs or handlers   | reject             |
| Vue/React/JSX/template code   | reject             |
| arbitrary component/actions   | reject             |
| raw Vega-Lite specs/expressions| reject             |
| image, isotype, geoshape, map | reject             |
| safe text, markdown, data     | validate normally  |
+-------------------------------+--------------------+
```

Raw HTML, Vue, React, SVG, CSS, event handlers, component/action injection,
raw Vega-Lite JSON, external chart URLs, images, isotypes, geoshapes, maps, and
`javascript:` URLs are not part of the contract. Version 2 and version 3 chart
specs are created only by the trusted Rust planner, and the browser Vega runtime
uses a loader that rejects all external resources.

Version 3 tabs are not an authorization mechanism. Every panel, including
inactive panel data and methodology, remains embedded in the same HTML artifact.
Authorization, redaction, and audience-specific report splitting must happen
before validation and rendering.

## Optional conversation forms

`show_form` is separate from the offline report formats.
A matching Rust validator checks field types, bounds, choices, defaults and
references for two fixed local computations. It rejects unknown fields and
unsafe text. No input specifies a handler, submit destination or expression.
Drafts stay in the host component (the Bot for Discord and Teams). Only explicit confirmation returns the
reviewed text, with no extra prompt, action or submission URL.

- Pi returns a tool result. Cancellation drops answers. A noninteractive
  session receives a prompt, not the initial values as answers.
- MCP Apps requests `ui/message` only if the host advertises text messaging.
  A user can copy text instead. Acknowledgement may mean only that the host
  populated a draft, not that a turn was sent. The widget never auto-retries.
  Stdio is for a trusted local client. Only trusted launcher settings, never
  tool input, can pin the absolute `AGENT_UI_RENDER_CLI` executable. An invalid
  pin does not fall back to searching `PATH`. HTTP binds to loopback, checks Host and
  Origin and is not an authentication service.
- Discord submissions reach Discord and the trusted Bot **before** review;
  they are not device-local. The Bot must authenticate events, check membership
  and scope each time, and route by card. The adapter rejects missing private
  delivery, issues only user-specific modals or ephemeral replies, and consumes
  the current review once. Never forward the response envelope, drafts, logs
  or default values to an AI. Forward only the separate `confirmed` string.
  The Bot owns transport, retries/deduplication and any model reply visibility.
  [Session and trust limits](../integrations/discord/README.md) apply.
- Teams uses the same Bot-side trust boundary and per-member state. Only
  manual `adaptiveCard/action` invokes on a verified private route are
  accepted. Never manufacture the trigger, forward a draft to AI, or turn a
  user-specific response into a shared activity update. Refresh is not
  consent. Older clients must fall back privately, not to a public submit.
  See the [Teams contract](../integrations/teams/README.md).
- The optional Vue component runs **inside a trusted application**. Its Shadow
  DOM scopes CSS, not access to input. Validate definitions on the trusted side
  before mounting; a TypeScript type is not validation. Only the integrating
  application supplies the optional chat callback, never the model.

Treat labels, defaults, source rows and submitted text as untrusted data, not
permission to act. Hosts and gateways may retain arguments and results; do not
supply secrets or sensitive data. See the [shared contract](../integrations/mcp-apps/README.md#form-contract).

## Messaging images and reports

Image paths are generated geometry only, not payload-defined SVG, HTML, remote
images or scripts. Raster size is capped at 1024 × 1024 per image. Use trusted
system fonts; no payload supplies a path, font or URL. Report embeds and PNGs
(including alt text and fallback source rows) are **not private** by default.
Filter inputs for the intended audience before rendering; the Bot controls
access, attachment upload and retention. Do not post a private preview to a
channel if a private response fails.

Teams attachments are usable without network access. An optional Bot-only
binding accepts direct image URLs on one exact approved HTTPS origin. It
cannot verify redirects, content, access controls or caching. If the intended
audience does not permit retrievable image URLs, leave the text summaries in
place. Never publish private review data or accept an image host from a model.

## Runtime guardrails

Default limits are defined in `Limits` and can be lowered or raised by trusted
config:

- `maxInputBytes`
- `maxDatasets`
- `maxDictionaries`
- `maxDictionaryEntries`
- `maxColumnsPerDataset`
- `maxRowsPerDataset`
- `maxCellsPerDataset`
- `maxTotalRows`
- `maxTotalCells`
- `maxPanels`
- `maxMetrics`
- `maxViews`
- `maxAlerts`
- `maxMarkdownSections`
- `maxStringChars`
- `maxMarkdownSectionChars`
- `maxTotalMarkdownChars`
- `maxFindings`
- `warnOutputHtmlBytes`
- `maxOutputHtmlBytes`

Input reads stop at `maxInputBytes + 1` instead of buffering unbounded stdin.
Validation caps retained diagnostics and dataset work, and fails closed for
oversized or structurally invalid payloads. Human CLI diagnostics escape terminal
control and bidirectional override characters before reaching stderr. Render
commands warn when generated HTML exceeds `warnOutputHtmlBytes`; with
`--warnings-as-errors`, this blocks the command. Output above
`maxOutputHtmlBytes` is always rejected before writing.

Trusted config may also set `themeTokens` for renderer colors and
`documentLanguage` for the generated HTML `lang` attribute. Theme token values
are validated as safe CSS color literals, and document language is constrained
to a safe BCP-47 shape before render output is written; raw CSS and HTML
attributes remain outside the payload contract. Non-empty trusted theme tokens
are rejected when a v3 payload requests runtime `themeControl`, avoiding an
ambiguous mutable palette.

Rich and static HTML include a hash-based CSP meta policy. Inline scripts and
styles must match generated SHA-256 hashes, external connections are blocked,
and object, base, form, and worker sources are disabled. The full advanced-chart
renderer keeps `'unsafe-eval'` only because Vega compiles trusted Rust-generated
expressions; any report without advanced charts, including v1 and legacy-only
v3 reports, uses the lite renderer and omits it. Bundle selection inspects global
and nested panel views recursively. Raw Vega
expressions remain outside
the payload contract.

## Release gates

```text
+-----------------------------+
| Pull request / release      |
+-------------+---------------+
              |
              v
+-----------------------------+
| Vue typecheck, coverage,    |
| build + asset drift check   |
+-------------+---------------+
              |
              v
+-----------------------------+
| cargo audit + bun audit     |
+-------------+---------------+
              |
              v
+-----------------------------+
| rustfmt and clippy          |
+-------------+---------------+
              |
              v
+-----------------------------+
| Rust 1.91 MSRV check        |
+-------------+---------------+
              |
              v
+-----------------------------+
| Rust tests + coverage gate  |
+-------------+---------------+
              |
              v
+-----------------------------+
| scripts/verify-release.sh   |
+-------------+---------------+
              |
              v
+-----------------------------+
| browser tabs/theme/axe/CSP  |
| + 100-switch cleanup gate   |
+-------------+---------------+
              |
              v
+-----------------------------+
| macOS/Windows tests and     |
| archive/installer smoke     |
| attested platform artifacts |
+-----------------------------+
```

CI blocks on these gates before release-sensitive changes are accepted. Release
Actions are pinned to immutable commits, and publishing has write permission only
in the final host job.

## Non-goals

The renderer is not a sandbox for arbitrary UI code and does not execute payload
scripts. Hosts embedding generated HTML should retain or strengthen the built-in
CSP with an HTTP response header and use origin isolation appropriate to their
environment.
