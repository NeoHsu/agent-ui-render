# Tabbed Reports (Compact v3)

Compact input `version: 3` adds a governed multi-panel report boundary while
preserving the version 1 and version 2 dataset and view tuples. Use it only when
one self-contained artifact needs distinct report sections. Use version 1 for a
single semantic report and version 2 for a single report with explicit advanced
chart families.

The canonical synthetic showcase is
`examples/v3-tabbed-fleet.input.json`. It contains 11 panels, 4 global metrics,
16 charts, 5 tables, methodology, and runtime theme control. Every name and
value in that fixture is invented.

## Minimal contract

```json
{
  "version": 3,
  "t": "Synthetic Service Review",
  "themeControl": {
    "light": "executive-clean",
    "dark": "technical-dark",
    "default": "system"
  },
  "d": [
    [
      "synthetic_usage",
      [["period", "s"], ["active", "n", "agents"]],
      [["P1", 42], ["P2", 48]]
    ]
  ],
  "m": [["Latest active", 48, "n", "agents"]],
  "panels": [
    [
      "overview",
      "Overview",
      {
        "t": "Synthetic overview",
        "s": "Invented aggregates for renderer demonstration.",
        "info": "No real service or person is represented.",
        "v": [
          [
            "t",
            0,
            0,
            [1],
            {
              "t": "Synthetic trend",
              "info": "Values are invented.",
              "span": "full"
            }
          ]
        ]
      }
    ],
    [
      "records",
      "Records",
      {
        "t": "Synthetic records",
        "v": [["r", 0, [0, 1], {"span": "full"}]]
      }
    ]
  ]
}
```

Validate and render it with the normal CLI:

```bash
agent-ui-render validate --warnings-as-errors input.json
agent-ui-render render html input.json report.html
agent-ui-render render static-html input.json report.static.html
```

Print the exact installed schemas with `schema print compact-v3`,
`normalized-v3`, and `spec-v3`.

## Panel shape

`panels` is an array of tuples:

```text
[id, label, content]
```

- `id` is a stable ASCII identifier used by `#panel=<id>` fragments.
- `label` is the tab and mobile-selector label.
- `content` accepts report blocks `t`, `s`, `a`, `m`, `i`, `md`, `v`, and `as`,
  plus `info` for restricted-Markdown methodology.
- Datasets remain global under top-level `d`; panels reference them by index.
  Panels cannot define local datasets, nested panels, themes, or theme controls.
- Panel IDs must be unique. Labels are case-sensitive after trimming; duplicate
  labels produce a warning.
- Default runtime limits allow 1–20 panels. Aggregate report limits still apply
  across global and panel blocks.

Global report blocks render before panel navigation. Each panel uses the same
fixed block order as earlier versions. IDs for planned blocks remain stable and
unique across the whole report.

## Methodology and layout metadata

Compact v3 permits presentation metadata only on the outermost view tuple:

```json
{"t": "View title", "info": "Restricted **Markdown**.", "span": "half"}
```

- `t` overrides the view title.
- `info` opens an accessible methodology disclosure. It uses the same restricted
  Markdown parser as normal narrative content; raw HTML is never rendered.
- `span` is `full` or `half`. Precise-record tables and wide chart families
  default to full width when no explicit span is supplied.

Nested layer/facet child views do not accept this metadata. The normalizer strips
presentation metadata before delegating chart semantics to the version 2
planner, so existing chart tuples retain their meanings.

## Rich HTML behavior

`render html` produces one offline HTML file with all normalized data and
renderer assets embedded.

- Desktop navigation implements WAI-ARIA tabs with automatic activation.
  Arrow Left/Right, Home, and End move focus and activate a panel.
- At mobile widths, a visibly labelled `Report section` selector replaces the
  tab row and retains a minimum 44 px target.
- Direct links use `#panel=<id>`. User switches call `history.replaceState`, so
  browsing panels does not grow browser history. Set the Vue `syncFragment`
  prop to `false` when a host owns URL state.
- Every tabpanel shell remains in the accessibility structure, but only active
  panel content is mounted. Switching panels finalizes old Vega views and
  disconnects their observers and keyboard handlers.
- Methodology opens by pointer or keyboard. Escape closes it and returns focus
  to its trigger.
- Report headings are `h1`; panel headings are `h2`; cards inside a panel start
  at `h3`. Restricted Markdown headings are offset to preserve that hierarchy.

## Theme control

`themeControl` is optional:

```json
{
  "light": "report-light",
  "dark": "technical-dark",
  "default": "system"
}
```

Allowed light themes are `report-light` and `executive-clean`; the dark theme is
`technical-dark`; `default` is `light`, `dark`, or `system`.

Theme precedence is:

1. host-provided Vue `theme` prop,
2. runtime `themeControl`,
3. fixed payload `theme`,
4. `report-light`.

A host theme hides the built-in toggle. A manual toggle stops following later
system preference changes. A runtime-controlled payload cannot be rendered with
non-empty trusted config `themeTokens`, because mutable mode selection and token
overrides would create an ambiguous palette. Theme changes rebuild mounted Vega
views and finalize the old views so chart colors follow the selected palette.
The standalone HTML body theme is synchronized with the renderer root.

Printing forces the runtime-controlled rich report to its light theme and prints
only the active panel. Use `render static-html` when the complete report must be
printed or archived.

## Static HTML behavior

`render static-html` expands every panel in source order. It includes:

- a table of contents linking to every panel,
- every panel heading and all panel content,
- open methodology details,
- one report footer,
- no JavaScript.

A dynamic `themeControl` report renders statically in its configured light
theme. A fixed payload theme remains fixed. Advanced charts use the existing
native static rendering or fact-preserving table fallback.

## Security and privacy

Tabs organize content; **they are not access control**. Hidden panel data,
datasets, methodology, and labels remain embedded in the same single HTML file.
Do not include data a recipient is not authorized to inspect. Split reports or
apply authorization before rendering when audiences differ.

Version 3 does not permit HTML, CSS, JavaScript, Vue components, raw SVG, raw
Vega-Lite, action handlers, external resources, or local panel datasets. The
same unsafe-content validation, recursive trusted-chart planning, output limits,
escaping, CSP, and no-network Vega loader apply to every global and panel block.
Only reports that recursively contain an advanced chart receive the full Vega
bundle and its narrowly scoped `'unsafe-eval'`; legacy-only v3 reports keep the
lite bundle and stricter CSP.

## Compatibility

Version 3 is additive at the version boundary. Versions 1 and 2 reject
`panels`, `themeControl`, `info`, and `span`; their normalized output, planned
block order, bundle selection, golden rendering behavior, and schema closure
remain unchanged. Do not change an earlier payload to version 3 unless it needs
native report panels or runtime theme control.
