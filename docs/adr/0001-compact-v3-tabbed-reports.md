# ADR 0001: Compact v3 tabbed reports

- Status: Accepted
- Date: 2026-07-27
- Accepted: 2026-07-28
- Target release: `v0.6.0`
- Base commit: `482c3f864f92d9392081c660ddf45ea625d3a458`
- Source plan revision: `7d5b86d54138a3a32eb5b631219b1f9f5ec467d8`
- Source plan SHA-256:
  `70b6c554c905598378e136457a9074f247702e4bc12cf1ab960f01cc5af51803`

## Context

Versions 1 and 2 produce a flat report. Version 2 already supports the chart
families needed by the reference report, but the renderer has no governed
report-level composition for tabs, runtime theme selection, or methodology
content.

The source plan proposes compact version 3 with global datasets, required
panels, a restricted theme control, methodology metadata, and governed view
width. The implementation must preserve all version 1 and version 2 contracts
and must not add model-authored HTML, CSS, JavaScript, components, SVG, or raw
Vega-Lite.

This ADR resolves implementation ambiguities that would otherwise cause schema,
Vue, static HTML, and browser behavior to diverge.

## Decision

### 1. Version boundary

Compact version 3 is opt-in and additive.

- Version 1 and version 2 schemas remain closed to version 3 keys.
- Version 1 and version 2 normalized and plan semantics remain unchanged.
- Version 3 reuses version 2 chart tuples and the trusted chart planner.
- Global datasets remain the only dataset declaration surface.
- The target crate and CLI release is `v0.6.0`.

### 2. Panel contract

A version 3 report requires one to twenty panels by default. The runtime limit
is configurable through `limits.maxPanels`.

Panel IDs use this ASCII pattern:

```text
^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$
```

IDs must be unique. Duplicate labels produce a warning after trimming leading
and trailing whitespace. Label comparison remains case-sensitive.

A panel is non-empty only when at least one of these conditions is true:

- `s` or `info` contains a non-whitespace character.
- At least one of `a`, `m`, `i`, `md`, `v`, or `as` is a non-empty array.

A panel title alone does not make a panel non-empty.

Global and panel-local content share one aggregate allowance for views,
metrics, alerts, Markdown sections, and Markdown characters. Datasets are
counted once at the report root.

### 3. View presentation metadata

Version 3 adds `info` and `span` only to the final options object of a top-level
view tuple in the report or panel `v` array.

Nested children inside `layer`, `facet`, `concat`, or `repeat` do not accept
`info` or `span`. A nested child has no independent report card to own this
metadata.

The normalizer removes these keys before invoking the version 2 trusted chart
planner. They never enter the generated Vega-Lite specification.

Normalized fields are:

- `methodology: Option<String>`
- `layout: Option<String>` with `auto`, `half`, or `full`

Unknown options remain errors.

### 4. Theme precedence and rendering

Theme precedence is:

1. A Vue host `theme` prop.
2. Runtime state from payload `themeControl`.
3. A fixed payload `theme`.
4. `report-light`.

Payload `theme` and `themeControl` are mutually exclusive. A host theme prop
turns off the built-in toggle while it is present.

For a report with `themeControl`:

- Rich HTML honors `light`, `dark`, or `system` as the initial mode.
- A manual toggle stops following later system preference changes.
- Static HTML uses `themeControl.light`.
- Rich HTML print uses the configured light theme.

For a report with a fixed `theme`, static HTML preserves that fixed theme.
This avoids changing existing fixed-theme behavior.

A non-empty trusted `themeTokens` configuration is incompatible with payload
`themeControl` in version 3. Version 0.6.0 has only one token set and cannot
safely guarantee contrast for both light and dark modes. Fixed themes may still
use trusted token overrides.

The renderer root is the source of truth for effective theme state. Standalone
HTML must cover the page with the root theme. A Vue handoff must not mutate the
host document body.

### 5. Vega theme lifecycle

Changing only a `data-theme` attribute cannot recolor an existing Vega SVG.
The Vega theme is read from computed CSS variables during compilation.

On effective theme change, each mounted advanced chart must:

1. Finalize its existing Vega view.
2. Compile the same trusted normalized specification with the new CSS tokens.
3. Create and run one replacement view.
4. Reinstall keyboard interactions once.

This is a renderer rerender, not report normalization or planner regeneration.
Only global charts and the active panel charts are mounted and rerendered.

### 6. Panel navigation and fragments

Desktop navigation follows the WAI-ARIA tabs pattern with automatic activation.
Arrow keys, Home, and End move focus and activate the target panel.

Mobile navigation uses a visibly labelled native select at widths up to 640 px.

The fragment grammar is exactly:

```text
#panel=<validated-panel-id>
```

The first panel is the fallback for an empty or invalid fragment. User panel
changes call `history.replaceState` and do not add a history entry. The
composable listens for external `hashchange` events and removes its listener on
unmount.

A host may disable fragment synchronization for a secondary renderer instance.
ARIA DOM IDs use a renderer-owned per-instance prefix. Payload panel IDs are
never interpolated into a selector.

### 7. Mount and cleanup semantics

All tabpanel shells remain in the DOM so ARIA references remain stable. Only the
active panel mounts report content.

Switching panels must unmount and finalize panel-local charts, disconnect their
resize observers, remove keyboard handlers, and reset panel chart selection.
Global chart state is not reset by a panel switch.

`KeepAlive`, Vue Router, and Pinia are not used.

### 8. Methodology disclosure

Methodology uses the existing restricted Markdown AST. Vue does not use
`v-html`, and payload content cannot select icons or components.

For mounted content, the disclosure target remains in the DOM while closed so
`aria-controls` stays valid and print CSS can reveal it. The trigger is a real
44 by 44 px button. Escape closes the disclosure and returns focus to its
trigger.

Static HTML emits an open `details` element. Rich HTML print reveals all
methodology belonging to global content and the active panel. Full-report
printing uses the all-panel static HTML output.

### 9. Heading context

The report header is `h1`. Panel headings are `h2`.

Global content cards use `h2`; Markdown headings inside a global card begin at
`h3`. Panel content cards use `h3`; Markdown headings inside a panel card begin
at `h4`.

Report content and safe Markdown components therefore receive an explicit,
typed heading context. Heading levels are never chosen by the payload.

### 10. Static HTML

Version 3 static HTML renders:

1. The report header and global blocks.
2. An anchor table of contents.
3. Every panel in payload order.
4. Panel methodology and all panel blocks.
5. One footer.

Static HTML does not simulate tabs and does not execute theme control.

### 11. Security and privacy

The existing unsafe-content scanner covers all nested strings. Panel IDs are
validated before DOM use. The fragment is compared only with validated IDs.

The renderer continues to reject external Vega resources, raw Vega-Lite, raw
HTML, raw SVG, model-authored code, URLs as data sources, classes, styles,
event handlers, and component names.

Fixtures, screenshots, Gists, CI artifacts, and repository history may contain
only synthetic and sanitized data.

### 12. Performance and deterministic evidence

Existing bundle limits remain unchanged:

- Full JavaScript: 1,000,000 raw and 350,000 gzip bytes.
- Lite JavaScript: 125,000 raw and 45,000 gzip bytes.

The version 0.5.1 baseline is:

- Full: 878,625 raw and 304,289 gzip bytes.
- Lite: 97,400 raw and 36,196 gzip bytes.
- CSS: 30,243 raw bytes.

The 11-panel browser startup hard limit remains 8,000 ms, with an engineering
target of 2,000 ms. Stable CI hard limits are 1,000 ms for a legacy-only panel
switch and 2,000 ms for an advanced-chart panel switch. The product targets
remain 150 ms and 500 ms respectively.

Cleanup, not elapsed time, is the assertion for the 100-switch stress test.
There must be no net growth in mounted Vega views, resize observers, or global
listeners after the final panel settles.

Screenshot dimensions are deterministic:

- Light desktop: 1600 by 1800 px.
- Dark desktop: 1600 by 1800 px.
- Mobile: 390 by 844 px.

## Component boundaries

- `AgentUiRenderer.vue` is a thin composition root.
- `ReportContent.vue` renders one ordered block collection.
- `ReportNavigation.vue` owns tabs and the mobile select presentation.
- `ReportPanel.vue` owns one tabpanel shell and active content boundary.
- `MethodologyDisclosure.vue` owns disclosure interaction and focus return.
- `ThemeToggle.vue` is presentational and emits a toggle action.
- `SafeMarkdownContent.vue` renders the shared safe Markdown AST.
- `usePanelNavigation.ts` owns active ID and fragment synchronization.
- `useThemeControl.ts` owns system preference and manual theme state.
- `view-layout.ts` is a pure layout function.

Props flow down and events flow up. Composables expose readonly state and
explicit actions.

## Delivery policy

Implementation proceeds as atomic tasks on one integration branch. Every task
starts from the exact predecessor commit, keeps tests green, and stops when an
allowed-path or contract ambiguity is encountered.

No implementation task may push, merge, tag, publish a release, change GitHub
settings, run a paid benchmark, or include private reference data.

No partial version 3 task is merged to `main`. The complete feature is reviewed
as one protected pull request unless a temporary public capability gate is
introduced and reviewed separately.

## Consequences

The additive domain fields are source-breaking for downstream Rust struct
literals, which is acceptable for the planned 0.x minor release. Serde defaults
and skip rules keep version 1 and version 2 serialized outputs stable when the
new fields are absent.

Theme changes intentionally recreate mounted Vega views. This costs more than a
CSS-only toggle but is required for correct chart colors and gives cleanup a
single testable path.

Full-report print is deliberately assigned to static HTML. Rich HTML can retain
active-only mounting without hiding information from the no-JavaScript export.

## Acceptance

The maintainer accepted this ADR on 2026-07-28. Tasks after `TASK-00` must use
these decisions as the frozen version 3 contract.
