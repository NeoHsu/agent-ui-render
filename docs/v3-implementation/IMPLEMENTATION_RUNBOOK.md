# Compact v3 implementation runbook

## Purpose

This package turns the compact v3 architecture plan into bounded tasks for a
coding agent. It is an execution protocol, not permission to publish or change
repository settings.

The implementation target is a governed, multi-panel, single-file report in
`v0.6.0`. Version 1 and version 2 behavior must remain compatible.

## Pinned inputs

- Repository base commit:
  `482c3f864f92d9392081c660ddf45ea625d3a458`
- Base release: `v0.5.1`
- Source Gist revision:
  `7d5b86d54138a3a32eb5b631219b1f9f5ec467d8`
- Source Gist SHA-256:
  `70b6c554c905598378e136457a9074f247702e4bc12cf1ab960f01cc5af51803`
- Contract ADR: `docs/adr/0001-compact-v3-tabbed-reports.md`

If any pinned input differs, stop and ask the maintainer to reconcile the
package. Do not silently implement a newer Gist revision.

## Required task order

```text
TASK-00 contract and execution freeze
    |
    v
TASK-01 schemas, domain, and validation
    |
    v
TASK-02 normalization and ui.spec planning
    |
    v
TASK-03 rich Vue renderer
    |
    v
TASK-04 static HTML, handoff, and CLI integration
    |
    v
TASK-05 browser hardening, docs, and release readiness
```

Run exactly one task at a time. A later task may start only after the prior task
meets its definition of done and the orchestrator supplies the exact predecessor
commit as `base_commit`.

## Branch strategy

Use a dedicated clean worktree and one integration branch. Do not work in a
personal dirty checkout.

The initial branch is `feat/v3-contract`. The maintainer may rename it to
`feat/v3-tabbed-reports` after `TASK-00` without changing the pinned base.

Do not merge partial tasks to `main`. Intermediate commits can expose incomplete
version 3 behavior even though all existing tests remain green. Open the final
pull request only after `TASK-05` passes.

## Per-task protocol

Before editing:

1. Read repository instructions and the task file completely.
2. Read the ADR and confirm its status is `Accepted` for tasks after `TASK-00`.
3. Obtain the exact `base_commit` from the orchestrator.
4. Verify `git rev-parse HEAD` equals that commit.
5. Verify `git status --short` is empty.
6. Load the required skills named by the task.
7. Inspect each relevant symbol before editing it.

During editing:

1. Modify only paths in the task allowlist.
2. Preserve version 1 and version 2 public contracts.
3. Add tests with behavior, not only snapshots.
4. Keep generated source and generated assets synchronized when required.
5. Use synthetic data only.
6. Stop rather than broadening payload or dependency surfaces.

Before completion:

1. Run the task's narrow checks.
2. Run its required regression checks.
3. Run LSP diagnostics on every changed source file.
4. Run `lens_diagnostics` in `all` mode.
5. Confirm `git diff --check` succeeds.
6. Review the diff for paths outside the allowlist.
7. Commit with the exact task commit message.
8. Report the resulting commit hash to the orchestrator.

The orchestrator records that hash in `PROGRESS.md` before starting the next
task. A task must not invent or guess a predecessor hash.

## Universal prohibitions

No task may:

- Push a branch or tag.
- Merge a pull request.
- Create a GitHub release.
- Change branch protection, rulesets, secrets, or repository settings.
- Run a paid model benchmark.
- Modify version 1 or version 2 schema acceptance.
- Add Router, Pinia, a runtime dependency, or a component registry.
- Accept model-authored HTML, CSS, JavaScript, raw SVG, or raw Vega-Lite.
- Add external data, fonts, images, fetches, maps, or geoshape.
- Add real division, plant, group, agent, or reference-report data.
- Copy a private reference screenshot into the repository or an artifact.
- Lower coverage, lint, security, accessibility, or performance gates.
- Use `--allow-dirty` as release evidence.

## Compatibility invariants

Every task must preserve these invariants:

- Version 1 remains a flat semantic report.
- Version 2 remains a flat report with governed advanced charts.
- Existing schema names continue to print the same versioned contracts.
- Existing normalized fields remain accessible at their current paths.
- Absent version 3 fields do not change serialized version 1 or version 2 data.
- Block order is alerts, metrics, insights, Markdown, views, assumptions.
- Pure legacy reports select the lite renderer and exclude `unsafe-eval`.
- Advanced reports select the full renderer and block external Vega resources.
- Static HTML remains JavaScript-free.
- No payload field selects a renderer component, class, style, or event.

## Quality gates

Use the smallest checks while iterating. The final task runs all gates.

### Rust contract changes

```bash
cargo fmt --all -- --check
cargo test -p agent-ui-render-core --locked
cargo test -p agent-ui-render --test e2e --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
```

### Vue renderer changes

```bash
make generate
(cd renderer-vue && bun run typecheck)
(cd renderer-vue && bun run lint)
(cd renderer-vue && bun run test)
bun scripts/check-performance-budgets.ts
```

### Full release-quality check

```bash
make check
```

The final evidence must come from a frozen install and a clean worktree. If a
local task runner is unavailable, stop and report the missing tool instead of
claiming the gate passed.

## Performance gates

Do not change these limits without a separate ADR:

- Full bundle raw: 1,000,000 bytes.
- Full bundle gzip: 350,000 bytes.
- Lite bundle raw: 125,000 bytes.
- Lite bundle gzip: 45,000 bytes.
- Browser startup hard limit: 8,000 ms.
- Legacy-only switch CI hard limit: 1,000 ms.
- Advanced-chart switch CI hard limit: 2,000 ms.

The 100-switch test is a cleanup assertion. Do not turn it into a fragile total
wall-clock benchmark.

## Security test requirements

At minimum, version 3 coverage must prove:

- Nested unsafe strings report their full JSON path.
- Panel IDs cannot alter selectors or HTML.
- `info` cannot emit raw HTML.
- `info` and `span` never enter Vega specifications.
- External Vega loaders still reject all resource requests.
- Pure legacy version 3 output omits Vega and `unsafe-eval`.
- Nested advanced panel charts select Vega and only then allow `unsafe-eval`.
- Embedded payload and script closing sequences remain escaped.
- Theme control cannot accept payload colors or CSS.
- Trusted theme tokens and runtime theme control follow the ADR conflict rule.

## Accessibility test requirements

At minimum, test:

- Tab, tablist, and tabpanel relationships.
- Roving tabindex and automatic activation.
- Arrow Left, Arrow Right, Home, and End.
- Visible mobile select label.
- Stable accessible names at mobile and desktop widths.
- Methodology click, Enter, Space, Escape, and focus return.
- Theme toggle accessible name and state.
- 44 by 44 px interactive targets with at least 8 px separation.
- Sequential heading hierarchy.
- Reduced-motion behavior.
- Serious and critical axe violations in light, dark, and mobile states.
- No page-level horizontal overflow at 390 by 844 px.

## Progress recording

`PROGRESS.md` is the coordination ledger. The agent running a task reports its
commit hash, checks, and deferred external gates. The orchestrator updates the
ledger before starting the next task.

Do not place credentials, machine-specific absolute paths, private data, or paid
benchmark prompts in the ledger.

## Final external gates

The following are intentionally outside coding-agent authority:

- Accepting the ADR.
- Enabling branch protection or a repository ruleset.
- Approving a paid benchmark budget.
- Pushing the implementation branch.
- Merging the protected pull request.
- Creating and publishing `v0.6.0`.
- Downloading and independently verifying published release artifacts.

A local implementation can be complete while these gates remain pending. It
must not be described as released.
