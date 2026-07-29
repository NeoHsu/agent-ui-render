# Agent UI Compact Input v3

Use compact `version: 3` only when one report artifact needs multiple named
sections. Version 3 reuses global datasets and all version 1 semantic views; it
also accepts version 2 advanced chart tuples. Read `dataset.md` before shaping
data and read `ui-input-v2.md` plus `charts-v2.md` before using an advanced chart
opcode.

Do not use v3 for an ordinary single-section dashboard. Stay on v1 for semantic
views or v2 for explicit advanced charts so the smallest compatible contract and
bundle are selected.

## Shape

```ts
type FixedTheme = "report-light" | "technical-dark" | "executive-clean";

type CompactV3 = {
  version: 3;
  t?: string;
  s?: string;
  dict?: Record<string, string[]>;
  d?: DatasetTuple[];             // global only
  a?: AlertTuple[];
  m?: MetricTuple[];
  i?: string[];
  md?: MarkdownTuple[];
  v?: V1OrV2ViewTuple[];
  as?: string[];
  panels: PanelTuple[];
  theme?: FixedTheme;
  themeControl?: {
    light: "report-light" | "executive-clean";
    dark: "technical-dark";
    default: "light" | "dark" | "system";
  };
  density?: "comfortable" | "compact";
  emphasis?: "strong" | "subtle";
};

type PanelTuple = [
  id: string,
  label: string,
  content: {
    t?: string;
    s?: string;
    info?: string;                // restricted Markdown methodology
    a?: AlertTuple[];
    m?: MetricTuple[];
    i?: string[];
    md?: MarkdownTuple[];
    v?: V1OrV2ViewTuple[];
    as?: string[];
  },
];
```

Panel content accepts only `t`, `s`, `info`, `a`, `m`, `i`, `md`, `v`, and
`as`. It cannot contain `version`, `dict`, `d`, `panels`, `theme`,
`themeControl`, `density`, or `emphasis`. Put dictionaries and reusable data
once at the top level; all global and panel views reference those datasets and
columns by zero-based indexes.

## Complete example

```json
{
  "version": 3,
  "t": "Synthetic Operations Review",
  "s": "Invented aggregate values for renderer demonstration.",
  "dict": {"period": ["P1", "P2"]},
  "themeControl": {
    "light": "executive-clean",
    "dark": "technical-dark",
    "default": "system"
  },
  "d": [
    [
      "synthetic_activity",
      [["period", "dict:period"], ["active", "n", "agents"], ["latency", "n", "ms"]],
      [[0, 42, 210], [1, 48, 185]]
    ]
  ],
  "m": [["Latest active", 48, "n", "agents"]],
  "a": [["w", "Synthetic data", "No real person or system is represented."]],
  "panels": [
    [
      "overview",
      "Overview",
      {
        "t": "Synthetic overview",
        "info": "All values are invented aggregates.",
        "v": [
          [
            "t",
            0,
            0,
            [1],
            {
              "t": "Synthetic activity",
              "info": "The two periods are placeholders.",
              "span": "half"
            }
          ],
          ["r", 0, [0, 1], {"t": "Synthetic records", "span": "half"}]
        ]
      }
    ],
    [
      "latency",
      "Latency",
      {
        "t": "Synthetic latency",
        "v": [["ln", 0, 0, [2], {"t": "Latency trend", "span": "auto"}]],
        "as": ["Values are fixture-only."]
      }
    ]
  ]
}
```

## Panel rules

- Author 1–20 panels by default.
- Use a stable restricted-ASCII `id`; it becomes the fragment
  `#panel=<id>`. IDs must be unique.
- Make `label` concise enough for a tab and mobile selector. Duplicate labels
  after trimming produce a warning; comparison remains case-sensitive.
- A panel must contain meaningful content. `t`, `s`, and `info` add context but
  should not replace evidence when the request expects data.
- Global blocks render before navigation. Panel blocks render in fixed order:
  alerts, metrics, insights, Markdown, views, assumptions.
- Keep aggregate dataset, row, cell, block, Markdown, and output limits in mind;
  panels do not reset any limit.

## View presentation metadata

In v3, append this object only to an outermost view tuple:

```json
{"t": "View title", "info": "Safe **Markdown**.", "span": "full"}
```

- `t`: title override.
- `info`: accessible methodology disclosure, using restricted Markdown.
- `span`: `auto`, `half`, or `full`. `auto` delegates layout choice to the
  renderer; omitting `span` is equivalent and more compact.

Do not put `info` or `span` on nested `layer` or `facet` child tuples. Treat
`half` as an opt-in comparison layout: both adjacent views must remain readable
at roughly half of the report width. Set `full` explicitly for long labels,
more than about eight categories, tables wider than three projected columns,
or any view that became cramped in preview. When `span` is omitted or `auto`,
the renderer may split multiple non-trend charts; do not rely on that heuristic
for dense data.

## Theme choice

A fixed `theme` and `themeControl` are mutually exclusive; the validator
rejects a payload containing both. Choose `themeControl` only when the recipient
needs a runtime light/dark toggle.
A host-provided theme overrides payload control. Trusted config `themeTokens`
cannot be combined with non-empty runtime `themeControl`.

For printing all panels, render `static-html`. Rich HTML prints only the active
panel and temporarily uses the light runtime theme. Static output expands all
panels and methodology in order.

## Safety and delivery

Tabs are organization, not access control. Every hidden panel and global dataset
remains embedded in the same single-file HTML. Exclude unauthorized or sensitive
data before rendering; do not assume an inactive tab hides it from the
recipient.

Never place raw HTML, CSS, JavaScript, SVG, Vega-Lite, Vue/React code, component
names, action handlers, or external resource URLs in v3 strings. Methodology is
restricted Markdown, not an escape hatch.

Before delivery:

```bash
agent-ui-render validate --warnings-as-errors input.json
agent-ui-render render html input.json report.html
```

Use `agent-ui-render schema print compact-v3` when the installed CLI and this
reference disagree; the installed schema and validator win.
