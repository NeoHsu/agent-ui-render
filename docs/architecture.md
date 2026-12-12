# Architecture

`agent-ui-render` separates agent-authored data, runtime validation, and visual
renderer authoring. Agents produce compact JSON. Rust turns that JSON into a
trusted runtime model. Vue is used only to maintain the rich browser renderer and
is bundled into the binary before release.

## System overview

```text
+----------------------------+
| Agent or host data source  |
+-------------+--------------+
              |
              v
+----------------------------+
| Compact JSON payload       |
| version: 1, 2, or 3       |
+-------------+--------------+
              |
              v
+----------------------------+
| agent-ui-render binary     |
| Rust runtime               |
+-------------+--------------+
              |
              v
+----------------------------+
| Validate compact v1/v2/v3  |
+-------------+--------------+
              |
              v
+----------------------------+
| Normalize to domain model  |
| domain::Report             |
+-------------+--------------+
              |
     +--------+--------+----------------+
     |                 |                |
     v                 v                v
+------------+  +---------------+  +----------------+
| Plan       |  | Render HTML   |  | Render Vue     |
| ui.spec    |  | or static     |  | handoff bundle |
+------------+  +---------------+  +----------------+
```

## Build-time asset flow

```text
DEVELOPMENT / RELEASE TIME

+----------------------------+      bun + Vite      +------------------------+
| renderer-vue/src           | -------------------> | generated/             |
| - AgentUiRenderer.vue      |                      | - renderer-lite.js      |
| - components/*.vue         |                      | - renderer.js (Vega)    |
| - agent-ui.css             |                      | - renderer.css          |
| - TypeScript helpers       |                      +-----------+------------+
+----------------------------+                                  |
                                                                | include_str!
                                                               v
                                                   +------------------------+
                                                   | release binary         |
                                                   | agent-ui-render        |
                                                   +-----------+------------+
                                                               |
                                                               v
INSTALLED USER RUNTIME                              +------------------------+
                                                    | native binary only     |
                                                    | no Node/Bun/npm/Vue    |
                                                    +------------------------+
```

## Runtime data flow

```text
+------------------------------+
| input.json                   |
| compact payload              |
+---------------+--------------+
                |
                v
+------------------------------+
| wire::compact                |
| parse tuples and short codes |
+---------------+--------------+
                |
                v
+------------------------------+
| validate                     |
| reject bad refs, unsafe      |
| content, and limit breaches  |
+---------------+--------------+
                |
                v
+------------------------------+
| normalize                    |
| expand labels, dictionary    |
| values, and references       |
+---------------+--------------+
                |
                v
+------------------------------+
| domain::Report               |
| schema=ui.input.normalized   |
+---------------+--------------+
                |
      +---------+---------+-------------------+
      |                   |                   |
      v                   v                   v
+-------------+    +--------------+    +----------------+
| ui.spec     |    | HTML outputs |    | Vue handoff    |
| plan JSON   |    | client/no-JS |    | source bundle  |
+-------------+    +--------------+    +----------------+
```

## Optional conversation hosts

Conversation adapters are consumers of the CLI, not dependencies of the Rust
crates or offline renderer. `integrations/shared/planner.ts` pipes compact
reports to `plan` and **separate** form definitions to `validate-chat-form`.
It returns a bounded report snapshot or a validated form, never UI code.
`integrations/shared/` owns the host-independent series, answers, checks,
local calculations and review text. Hosts own draft lifetime and delivery:

- `integrations/pi/` draws native terminal charts and edits forms in the Pi
  editor slot. Only confirmation resolves the tool with answers.
- `integrations/mcp-apps/` serves one hashed UI resource over stdio or HTTP.
  Its widget reads tool results and checks messaging capabilities at runtime.
  The generated stdio config pins `AGENT_UI_RENDER_CLI` to the matching
  binary, independent of the client's `PATH`. HTTP origin checks are separate
  from sandbox identity: `integrations/chatgpt/` adds the ChatGPT template
  alias and optional widget domain; standard MCP Apps omit that domain.
- `integrations/discord/` is a local, optional Bot-side adapter, not a Bot
  framework. It converts validated forms to native modals, scopes drafts
  per authorized actor, and returns reviewed text separately from the
  ephemeral Discord response. It reuses the shared answers and calculation
  functions via TypeScript or a JSON Lines pipe. See the [integration contract](../integrations/discord/README.md).
- `integrations/teams/` maps the same validated fields to Adaptive Cards and
  handles manual, user-specific invokes. Both Bot adapters share scoped slots,
  expiry, one-shot consumption and JSON Lines framing in `integrations/shared/bot*.ts`.
  Each adapter owns its controls and checks its own private delivery capability.
  See the [Teams contract](../integrations/teams/README.md).
- `integrations/web/` provides DOM controls and SVG charts without a host SDK.
  The MCP widget and optional `renderer-vue/interactive/AgentForm.vue` use
  those controls. Neither is imported by `renderer-vue/src` or shipped in the
  HTML, static HTML or Vue source handoff.

See [MCP client setup and host acceptance](../integrations/mcp-apps/README.md)
and the [form security boundary](security-model.md#optional-conversation-forms).

## Repository map

```text
+-------------------------------+--------------------------------------+
| Path                          | Role                                 |
+-------------------------------+--------------------------------------+
| crates/agent-ui-render-cli    | CLI surface, IO, output, exits       |
| crates/agent-ui-render-core   | Wire, domain, validation, rendering  |
| renderer-vue/src              | Vue/CSS/TS renderer source           |
| generated                     | Embedded renderer JS and CSS         |
| schemas                       | JSON Schema mirrors                  |
| examples                      | Compact payload smoke inputs         |
| skills/agent-ui-render        | Agent-facing authoring contract      |
| docs                          | User, maintainer, release guidance   |
+-------------------------------+--------------------------------------+
```

## Internal module boundaries

Large orchestration surfaces are divided by responsibility rather than file type:

| Area | Modules | Boundary |
| --- | --- | --- |
| CLI commands | `commands/payload.rs`, `render.rs`, `schema.rs`, `common.rs` | command orchestration stays separate from bounded IO/config helpers |
| Shared validation | `validate/shared/{general,content,datasets,presentation,types}.rs` | compact and normalized validators share invariants without sharing diagnostics policy |
| Native chart models | `renderer-vue/src/chart-model/{line,scatter,pie,bar,shared}.ts` | chart-family geometry is isolated behind the stable `chart-model.ts` facade |
| Browser smoke | `scripts/v2-smoke-*` and `scripts/v3-smoke-*` | entry scripts parse arguments; focused scenario modules own assertions |
| Token benchmark | `benchmarks/token_ab/` | validation, execution, reporting, and CLI concerns are importable and independently testable; `benchmarks/token-ab/run.py` remains the compatibility launcher |

The Vue handoff asset manifest includes every chart-model and shared chart-frame module. Adding a
renderer source dependency therefore requires updating `VUE_HANDOFF_FILES` and the handoff e2e
assertions together.

## Dependency direction

```text
+----------------------------+
| agent-ui-render-cli        |
| args, IO, output, exits    |
+-------------+--------------+
              |
              v
+----------------------------+
| agent-ui-render-core       |
| runtime semantics          |
+-------------+--------------+
              ^
              |
+-------------+--------------+
| generated renderer assets  |
| frozen build output        |
+-------------+--------------+
              ^
              |
+-------------+--------------+
| renderer-vue/src           |
| build-time authoring only  |
+----------------------------+
```

The dependency direction is one way: CLI to core, and Vue source to generated
assets to the embedded Rust runtime. The core never depends on the CLI, and the
installed binary never depends on Node, Bun, Vue, or `node_modules`. Compact wire
values cross into the hand-written `domain::Report` boundary only after
validation and normalization; raw payload-authored HTML, CSS, JavaScript, and
Vega specifications are never browser inputs.

Schemas, examples, CLI documentation, and `skills/agent-ui-render/` are checked
mirrors of the Rust contract rather than independent implementations. Their
parity gates are part of the repository architecture, not optional release
cleanup.

## Quality-gate layers

| Layer | Portable entry point | Enforced contract |
| --- | --- | --- |
| Inner loop | focused `make` or `mise run` task | one subsystem |
| Security | `make security-check` | secrets, licenses, sources, advisories |
| Pull request | `make pr-check` | complete local release-quality gate |
| CI quality | parallel quality, renderer, coverage, integration, MSRV, workflow-security, and platform jobs | independent contract gates |
| CI acceleration | sccache, cargo-nextest, and pinned prebuilt tools | same behavior with faster feedback |
| Release | `.github/workflows/release.yml` | repeated gates, fail-closed installers, checksums, provenance |

Pinned tool versions live in `mise.toml` and are checked against CI by repository
tooling tests. See
[`ADR 0002`](adr/0002-boundaries-and-quality-gates.md) for the boundary and gate
decision.

## Renderer modes

| Mode | Command | Runtime dependency | Notes |
| --- | --- | --- | --- |
| Vue client HTML | `render html` | Browser JS | Rich preview |
| Static HTML | `render static-html` | None | Rust no-JS fallback |
| Vue handoff | `render vue` | Vue app build | Source handoff |
| Chart PNG | `render png` | Local system fonts | One semantic trend or signed ranking |
| Discord report | `render discord` | Local fonts for charts | Native message plus base64 files, no transport |
| Teams report | `render teams` | Local fonts for charts | Adaptive Card plus PNGs, no hosting |

`render/png_chart` consumes normalized views and the existing chart helpers,
not authored SVG or HTML. `fontdb` discovers installed faces, `swash` draws
outline text and trusted path geometry, and `png` encodes a bounded RGB image.
`render/messaging.rs` prepares one bounded set of text, metrics, projected
records and chart bytes. `render/discord.rs` uses embeds and attachment URLs;
`render/teams.rs` uses an Adaptive Card with safe summaries and separate image
slots. Neither report command needs a form adapter, browser or platform SDK.

The default HTML is not SSR. It embeds normalized payload JSON plus the bundled
Vue renderer. Reports without governed advanced chart views receive
`renderer-lite.js`; reports containing an advanced chart anywhere in global or
nested v3 panel content receive the full `renderer.js` Vega runtime. For no-JS
artifacts, use `render static-html`.

## Version 3 panel flow

Compact v3 adds hierarchy without adding a second data boundary. Datasets remain
global; the normalizer expands each `[id, label, content]` panel, strips
outermost-only `info`/`span` presentation metadata before chart planning, and
assigns globally deterministic block IDs. The rich renderer preserves all
`tabpanel` shells but mounts content only for the active panel. Deactivation
unmounts Vue chart components, which finalize Vega views and disconnect
observers and keyboard handlers.

The static renderer follows a different presentation path over the same
normalized report: table of contents, every panel in source order, open
methodology, then one footer. See `docs/tabbed-reports-v3.md`.

## Source of truth

```text
+--------------------------+-----------------------------------------+
| Concern                  | Source of truth                         |
+--------------------------+-----------------------------------------+
| Public payload contract  | Rust wire parser and validator          |
| Runtime semantics        | Rust domain::Report and normalize/spec  |
| Static rendering         | Rust render module                      |
| Rich browser visuals     | renderer-vue/src, then generated assets |
| Schema integration       | schemas/ mirrors Rust behavior          |
| Host policy              | trusted config, never payload fields    |
+--------------------------+-----------------------------------------+
```

Rust is the runtime source of truth for validation, normalization, planning,
trusted Vega-Lite specification generation, and static rendering. Vue remains
the source of truth for visual component maintenance in the client preview and
handoff bundle. Vega and Vega-Lite are bundled build-time dependencies used for
advanced version 2 or version 3 charts; payload authors never provide raw
Vega-Lite specs.
