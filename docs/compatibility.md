# Compatibility Policy

## Stable boundary

The stable model-authored boundaries are compact input `version: 1` for
semantic report views, `version: 2` for explicit governed chart families, and
`version: 3` for native multi-panel reports. Public tools should author only
these compact wire formats. Rust validation is the source of truth; JSON Schemas
mirror the contracts for integration checks.

```text
+--------------------------+
| Public agents and tools  |
+------------+-------------+
             |
             v
+--------------------------+
| Compact JSON             |
| version: 1, 2, or 3     |
+------------+-------------+
             |
             v
+--------------------------+
| Rust source of truth     |
| parse, validate,         |
| normalize                |
+------------+-------------+
             |
       +-----+---------+----------------+
       |               |                |
       v               v                v
+-------------+ +--------------+ +---------------+
| Normalized  | | ui.spec JSON | | Rendered      |
| report JSON | | debug/plan   | | artifacts     |
+-------------+ +--------------+ +---------------+
```

Normalized reports (`schema: "ui.input.normalized"`) and UI specs
(`schema: "ui.spec"`) are runtime/tooling artifacts, not the LLM authoring
contract.

## Skill and CLI pairing

CLI semver, Skill semver, and compact input `version` are separate values. The
Skill and CLI do not need the same number as a payload, but the CLI must support
every input/schema capability that the Skill may author. Release artifacts keep
the Skill's recommended CLI version equal to the package version.

`skills/agent-ui-render/compatibility.json` is the machine-readable source for
the Skill version, minimum/recommended CLI range, input versions, and required
schema names. Verify a pair offline with:

```bash
agent-ui-render --warnings-as-errors skill check skills/agent-ui-render --discover
```

A missing manifest fails closed as a legacy or incomplete Skill. A CLI newer
than the Skill is compatible by default but reports `skill-outdated`; agents and
CI use `--warnings-as-errors` so missing newer capabilities cannot pass
silently. A Skill requiring a newer CLI is incompatible. `--discover` checks
only explicit, environment-provided, bounded project-ancestor, and common
user-level paths; it does not recursively scan user files. The checker performs
no network update lookup, so two equally old but mutually compatible artifacts
cannot discover a newer release.

## Versioning rules

- Additive changes that old renderers can safely ignore may stay in version 1
  only when they do not change existing field meaning.
- New compact codes, changed tuple shapes, removed fields, or changed semantics
  require a new input version unless added to the explicitly extensible v2 chart
  registry without changing an existing tuple meaning.
- Versions 1 and 2 remain closed to v3-only `panels`, `themeControl`, `info`, and
  `span` fields. Their normalized output, block ordering, and render semantics
  remain frozen.
- Version 3 reuses existing dataset and view meanings; panel hierarchy and
  outermost presentation metadata are additive only at the v3 boundary.
- Raw Vega-Lite specifications are not a compatibility boundary; Vega-Lite is
  an internal replaceable renderer.
- Schema files must stay in parity with Rust constants and validators. CI tests
  validate examples against Rust and JSON Schema and compare schema enums with
  centralized Rust mappings.

## Contract change flow

```text
+------------------------------+
| Contract idea                |
+--------------+---------------+
               |
               v
+------------------------------+
| Additive and ignorable by    |
| old renderers?               |
+--------------+---------------+
               |
        +------+------+
        |             |
        v             v
+---------------+ +----------------------+
| YES           | | NO                   |
| stay v1 if    | | create new compact   |
| meanings hold | | input version        |
+-------+-------+ +----------+-----------+
        |                    |
        +----------+---------+
                   |
                   v
+------------------------------+
| Update Rust source of truth  |
+--------------+---------------+
               |
               v
+------------------------------+
| Update schemas, examples,    |
| skills, docs, and tests      |
+--------------+---------------+
               |
               v
+------------------------------+
| Update renderer if visuals   |
| or planning behavior change  |
+--------------+---------------+
               |
               v
+------------------------------+
| make check                   |
+------------------------------+
```

## Release requirements for contract changes

A contract change is not releasable until all of these agree:

1. `wire::compact` code mappings and tuple interpretation.
2. `domain::report` constants/structs.
3. Rust validators and normalizer.
4. JSON Schemas under `schemas/`.
5. Examples and skill reference docs.
6. Normalize/plan golden tests and schema parity tests.
7. Vue types/components when visual behavior changes.
8. Browser navigation, theme, accessibility, resource-lifecycle, static-panel,
   and legacy regression gates when panel behavior changes.
9. `compatibility.json`, the CLI package version, and `skill check` release gate.

## Version 3 compatibility boundary

A v3 payload may place global blocks before a required `panels` array. Every
panel references only global datasets and may contain v1 or v2 view tuples.
Outermost view metadata controls methodology and span but is removed before
chart planning, so chart semantics stay compatible. Version 3 does not redefine
v1/v2 tuples.

Rich output mounts only the active panel; static output expands all panels. This
is a rendering-mode difference, not an authorization boundary: inactive panel
data remains in the artifact. See `docs/tabbed-reports-v3.md` for the complete
contract.

## Compatibility checklist

```text
+--------------------------------------------------+
| Before merging a contract change                 |
+--------------------------+-----------------------+
| Examples                 | old and new cases pass |
| Schemas                  | match Rust behavior   |
| Agent docs               | explain authoring     |
| Safety checks            | still fail closed     |
| Limits                   | remain host policy    |
+--------------------------+-----------------------+
```
