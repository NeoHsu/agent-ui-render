# TASK-02: Normalize and plan version 3 panels

## Metadata

- State: Blocked on `TASK-01`
- `base_commit`: Exact `TASK-01` commit recorded in `PROGRESS.md`
- Depends on: `TASK-01`
- Expected commit:
  `feat(core): normalize and plan v3 panels`

## Goal

Normalize validated compact version 3 input into the public domain model and
plan hierarchical `ui.spec` output. Reuse the trusted version 2 chart builder
without allowing UI metadata into Vega-Lite.

## Required skills

- Rust engineering and testing guidance.
- LSP navigation and diagnostics.

## Allowed paths

- `crates/agent-ui-render-core/src/normalize/mod.rs`
- `crates/agent-ui-render-core/src/spec/mod.rs`
- `crates/agent-ui-render-core/src/wire/compact/**`
- `crates/agent-ui-render-core/src/wire/v3/**`
- `crates/agent-ui-render-core/tests/core.rs`
- `crates/agent-ui-render-core/tests/core/compact.rs`
- `crates/agent-ui-render-core/tests/core/panels.rs`
- `crates/agent-ui-render-core/tests/core/schemas.rs`
- `schemas/v3/spec.schema.json`
- `docs/v3-implementation/PROGRESS.md`

## Forbidden paths

- `crates/agent-ui-render-core/src/render/**`
- `crates/agent-ui-render-cli/**`
- `renderer-vue/**`
- `generated/**`
- `examples/**`
- `skills/**`
- `.github/**`
- Package versions

## Steps

1. Dispatch compact version 3 through a dedicated version 3 normalizer path.
2. Normalize datasets once before global and panel content.
3. Extract outermost `info` and `span` before legacy or version 2 chart
   normalization.
4. Reject or preserve diagnostics for nested metadata according to the ADR.
5. Pass a base JSON path through nested view normalization warnings.
6. Keep external dataset reference alerts global.
7. Keep a skipped panel view alert in its owning panel.
8. Preserve payload panel order and report block order.
9. Refactor planner helpers to accept content slices, datasets, heading context,
   and an optional ID scope without changing version 1 or version 2 output.
10. Emit version 3 global blocks and hierarchical panels.
11. Include panel title, summary, methodology, and deterministic scoped blocks.
12. Include view methodology and layout in the corresponding version 3 block.
13. Ensure every panel block ID is unique and begins with a safe panel scope.
14. Keep `ui.spec` free of HTML, CSS, component names, and DOM details.
15. Add normalized and plan golden assertions for global content, three panels,
    legacy views, advanced views, and projected record columns.
16. Assert that generated Vega specifications contain neither `info` nor
    `span`.
17. Assert byte-equivalent version 1 and version 2 normalized and plan fixtures
    wherever existing tests expose stable values.

## Required tests

```bash
cargo fmt --all -- --check
cargo test -p agent-ui-render-core --locked compact
cargo test -p agent-ui-render-core --locked panels
cargo test -p agent-ui-render-core --locked schemas
cargo clippy -p agent-ui-render-core --all-targets --locked -- -D warnings
```

Run LSP and Lens diagnostics on all changed Rust files.

## Definition of done

- `normalize_report` accepts versions 1, 2, and 3.
- Version 3 normalized output passes its schema.
- Version 3 plan output passes its schema.
- Global and panel block order is deterministic.
- Panel block IDs are deterministic, scoped, and unique.
- All version 2 chart families remain available in version 3.
- UI metadata is absent from trusted Vega-Lite specs.
- Version 1 and version 2 tests remain green without schema expansion.
- No renderer, CLI, Vue, generated asset, example, or skill changed.
- Required checks and diagnostics pass.

## Stop conditions

Stop if:

- The predecessor commit is missing or HEAD differs.
- A nested option needs a new version 2 chart language.
- Planner output would contain renderer component or DOM information.
- A version 1 or version 2 golden value changes unexpectedly.
- A new runtime dependency appears necessary.
- Any change outside the allowlist is required.

## Next task gate

The orchestrator records this task's exact commit in `PROGRESS.md`. `TASK-03`
starts from that commit with a clean working tree.
