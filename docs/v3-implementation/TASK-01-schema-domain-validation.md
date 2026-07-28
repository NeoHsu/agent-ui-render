# TASK-01: Add schemas, domain types, and validation

## Metadata

- State: Blocked on `TASK-00`
- `base_commit`: Exact `TASK-00` commit recorded in `PROGRESS.md`
- Depends on: `TASK-00`
- Expected commit:
  `feat(schema): define compact v3 panel contract`

## Goal

Define version 3 data structures and reject invalid compact and normalized
payloads without enabling arbitrary rendering capabilities. Keep version 1 and
version 2 behavior unchanged.

## Required skills

- Rust engineering and testing guidance.
- LSP navigation and diagnostics.

## Allowed paths

- `crates/agent-ui-render-core/src/domain/report.rs`
- `crates/agent-ui-render-core/src/lib.rs`
- `crates/agent-ui-render-core/src/options.rs`
- `crates/agent-ui-render-core/src/wire/mod.rs`
- `crates/agent-ui-render-core/src/wire/compact/codes.rs`
- `crates/agent-ui-render-core/src/wire/compact/views.rs` only to initialize
  new domain fields to `None`
- `crates/agent-ui-render-core/src/wire/v2.rs` only to initialize new domain
  fields to `None`
- `crates/agent-ui-render-core/src/wire/v3/**`
- `crates/agent-ui-render-core/src/validate/**`
- `crates/agent-ui-render-core/tests/core.rs`
- `crates/agent-ui-render-core/tests/core/panels.rs`
- `crates/agent-ui-render-core/tests/core/schemas.rs`
- `crates/agent-ui-render-core/tests/core/validation.rs`
- `schemas/config.schema.json`
- `schemas/v3/compact.schema.json`
- `schemas/v3/normalized.schema.json`
- `schemas/v3/spec.schema.json`
- `docs/v3-implementation/PROGRESS.md`
- `docs/v3-implementation/TASK-01-schema-domain-validation.md` only to
  reconcile mechanically required constructor paths

## Forbidden paths

- `crates/agent-ui-render-core/src/normalize/**`
- `crates/agent-ui-render-core/src/spec/**`
- `crates/agent-ui-render-core/src/render/**`
- `crates/agent-ui-render-core/src/wire/compact/mod.rs`
- Version 1 or version 2 normalization behavior
- `crates/agent-ui-render-cli/**`
- `renderer-vue/**`
- `generated/**`
- `examples/**`
- `skills/**`
- `.github/**`
- Package versions

## Steps

1. Add `FORMAT_VERSION_V3` and strongly bounded version 3 domain types.
2. Add `ThemeControl`, `ReportPanel`, panel fields on `Report`, and presentation
   fields on `ViewIntent`.
3. Use Serde defaults and skip rules so absent fields do not alter version 1 or
   version 2 serialization.
4. Add `max_panels` and `maxPanels` with a default of twenty.
5. Define version-specific top-level key sets. Do not let version 1 or version 2
   accept `panels` or `themeControl`.
6. Add standalone version 3 compact, normalized, and spec schemas.
7. Require all three `themeControl` fields and reject unknown values.
8. Encode outermost-only `info` and `span` options in the compact schema.
9. Add path-aware compact panel validation.
10. Add path-aware normalized panel validation.
11. Enforce unique IDs, duplicate-label warnings, panel emptiness, and the
    `theme` versus `themeControl` conflict.
12. Enforce aggregate global plus panel limits.
13. Count methodology against per-section and total Markdown limits.
14. Validate nested view references and metadata without sending them to the
    version 2 planner in this task.
15. Accept explicit normalized charts in versions 2 and 3 only.
16. Prove the unsafe-content scanner reports complete nested paths.
17. Add schema and manual-validator parity tests.
18. Add tests proving version 1 and version 2 reject every version 3 key.

## Required tests

```bash
cargo fmt --all -- --check
cargo test -p agent-ui-render-core --locked panels
cargo test -p agent-ui-render-core --locked schemas
cargo test -p agent-ui-render-core --locked validation
cargo clippy -p agent-ui-render-core --all-targets --locked -- -D warnings
```

Run LSP and Lens diagnostics on all changed Rust files.

## Definition of done

- All three version 3 schemas compile under JSON Schema draft 2020-12.
- Compact and normalized validators accept one valid three-panel fixture built
  in test code.
- Invalid IDs, duplicate IDs, duplicate labels, empty panels, unknown keys,
  theme conflicts, invalid enums, nested unsafe strings, and bad references are
  covered.
- Aggregate `maxPanels`, views, metrics, alerts, Markdown sections, and Markdown
  character limits are covered.
- `Report::default()` remains version 1 and omits new empty fields.
- Version 1 and version 2 schema and validator tests remain green.
- No normalizer, planner, renderer, CLI, Vue, or generated asset changed.
- Required checks and diagnostics pass.

## Stop conditions

Stop if:

- The ADR is not `Accepted`.
- `base_commit` is missing or does not equal HEAD.
- A validator decision is not covered by the ADR.
- Implementing validation requires loosening a version 1 or version 2 schema.
- A new dependency appears necessary.
- Any change outside the allowlist is required.

## Next task gate

The orchestrator records this task's exact commit in `PROGRESS.md`. `TASK-02`
starts from that commit with a clean working tree.
