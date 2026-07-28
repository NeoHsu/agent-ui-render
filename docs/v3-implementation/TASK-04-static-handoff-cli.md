# TASK-04: Complete static HTML, handoff, and CLI integration

## Metadata

- State: Blocked on `TASK-03`
- `base_commit`: Exact `TASK-03` commit recorded in `PROGRESS.md`
- Depends on: `TASK-03`
- Expected commit:
  `feat(static): render expanded v3 report panels`

## Goal

Complete all non-browser and command-line paths for version 3. Static HTML must
expand every panel, rich HTML must choose the correct bundle recursively, and
Vue handoff consumers must receive a complete typed source package.

## Required skills

- Rust engineering and testing guidance.
- Vue best practices for handoff type contracts.
- LSP navigation and diagnostics.

## Allowed paths

- `crates/agent-ui-render-core/src/markdown/**`
- `crates/agent-ui-render-core/src/render/**`
- `crates/agent-ui-render-core/tests/core.rs`
- `crates/agent-ui-render-core/tests/core/panels.rs`
- `crates/agent-ui-render-core/tests/core/rendering.rs`
- `crates/agent-ui-render-cli/src/cli.rs`
- `crates/agent-ui-render-cli/src/commands/mod.rs`
- `crates/agent-ui-render-cli/tests/e2e.rs`
- `renderer-vue/src/HANDOFF.md`
- `renderer-vue/src/handoff-package.json`
- `scripts/verify-release.sh`
- `docs/v3-implementation/PROGRESS.md`

## Forbidden paths

- Payload schema shapes
- Version 1 or version 2 schema files
- Vue component behavior completed in `TASK-03`
- Generated bundles
- Public user documentation and skills
- `.github/**`
- Package dependencies
- Package versions

## Steps

1. Refactor static block rendering to accept content slices and heading context.
2. Preserve the existing version 1 and version 2 static output semantics.
3. For version 3, render global content, an anchor table of contents, every
   panel in order, and one footer.
4. Render panel headings as `h2` and panel cards as `h3`.
5. Add a safe Markdown heading offset to the Rust parser or renderer.
6. Render methodology as open `details` content in static HTML.
7. Use `themeControl.light` for dynamic-theme static output.
8. Preserve a fixed payload theme in static output.
9. Recursively scan global and panel views for advanced charts.
10. Keep pure legacy version 3 HTML on the lite bundle without `unsafe-eval`.
11. Select the full bundle and Vega CSP only when any nested view is advanced.
12. Enforce the ADR conflict between non-empty trusted theme tokens and version
    3 runtime theme control at the CLI configuration boundary.
13. Add `compact-v3`, `normalized-v3`, and `spec-v3` schema print variants.
14. Update CLI help to say version 1, version 2, and version 3.
15. Exercise validate, normalize, plan, rich HTML, static HTML, and Vue handoff
    with a synthetic test payload.
16. Ensure Vue handoff includes every imported source file and no new runtime
    dependency.
17. Compile a temporary handoff consumer with `vue-tsc --noEmit`.
18. Extend release verification with version 3 lite and full cases.
19. Prove hard output limits remain atomic for version 3.
20. Prove payload and closing-script escaping remain safe in both render modes.

## Required tests

```bash
cargo fmt --all -- --check
cargo test -p agent-ui-render-core --locked rendering
cargo test -p agent-ui-render-core --locked panels
cargo test -p agent-ui-render --test e2e --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
./scripts/verify-release.sh
```

Run LSP and Lens diagnostics on all changed source files.

## Definition of done

- All three version 3 schemas print as valid JSON.
- Every CLI pipeline accepts a valid version 3 synthetic payload.
- Static HTML contains a TOC, every panel, every methodology block, and one
  footer.
- Static HTML contains no JavaScript.
- Rich version 3 lite output excludes Vega and `unsafe-eval`.
- A nested advanced chart selects full Vega output and the minimal CSP
  exception.
- External Vega resources remain blocked.
- Theme token conflict behavior has a clear CLI diagnostic and test.
- Vue handoff consumer typechecking passes.
- Version 1 and version 2 release verification remains green.
- Required checks and diagnostics pass.

## Stop conditions

Stop if:

- The predecessor commit is missing or HEAD differs.
- Static output would hide a panel or methodology.
- Correct bundle selection requires broadening CSP for a legacy-only report.
- A handoff consumer needs a new runtime dependency.
- A public API must break beyond the accepted version 3 domain additions.
- Any change outside the allowlist is required.

## Next task gate

The orchestrator records this task's exact commit in `PROGRESS.md`. `TASK-05`
starts from that commit with a clean working tree.
