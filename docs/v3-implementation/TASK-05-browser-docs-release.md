# TASK-05: Harden browser UX, docs, and release readiness

## Metadata

- State: Blocked on `TASK-04`
- `base_commit`: Exact `TASK-04` commit recorded in `PROGRESS.md`
- Depends on: `TASK-04`
- Expected commit:
  `test(release): complete v3 report delivery gates`

## Goal

Add the sanitized 11-panel showcase, browser and accessibility gates,
deterministic screenshots, complete documentation, skill guidance, and local
`v0.6.0` release readiness. Do not publish anything.

## Required skills

- Vue best practices for any renderer fixes.
- UI and accessibility review guidance.
- Skill hygiene before changing the repository skill.
- LSP navigation and diagnostics.

## Allowed paths

- `examples/v3-tabbed-fleet.input.json`
- `docs/**`
- `README.md`
- `skills/agent-ui-render/**`
- `scripts/interaction-smoke.sh`
- `scripts/interaction-smoke.ts`
- `scripts/v3-interaction-smoke.ts`
- `scripts/capture-v3-showcase.sh`
- `scripts/check-doc-examples.sh`
- `scripts/check-cli-docs.sh`
- `scripts/check-performance-budgets.ts`
- `scripts/check-workflows.sh`
- `scripts/verify-release.sh`
- `Makefile`
- `.github/workflows/ci.yml`
- `.github/workflows/release.yml`
- `renderer-vue/src/**` only for defects found by browser gates
- `renderer-vue/tests/**`
- `generated/renderer.js`
- `generated/renderer-lite.js`
- `generated/renderer.css`
- `crates/agent-ui-render-core/tests/**`
- `crates/agent-ui-render-cli/tests/e2e.rs`
- `crates/agent-ui-render-cli/Cargo.toml` for version `0.6.0` only
- `crates/agent-ui-render-core/Cargo.toml` for version `0.6.0` only
- `Cargo.lock` for version synchronization only
- `docs/v3-implementation/PROGRESS.md`

## Forbidden paths

- Compact version 3 contract changes
- New payload fields or chart families
- New dependencies
- Branch protection or repository settings
- Paid benchmark execution
- Tag, release, push, or merge operations
- Private reference HTML, data, names, or screenshots

## Steps

1. Create a sanitized synthetic fixture with eleven panels, four global metrics,
   one privacy alert, about sixteen charts, five tables, methodology, and theme
   control.
2. Use only invented names and aggregate synthetic values.
3. Add a dedicated version 3 browser smoke when extending the existing
   44-chart script would make either scenario less deterministic.
4. Test all panel labels and headings, direct fragment load, and fragment
   replacement without history growth.
5. Test tab keyboard behavior and the mobile select.
6. Test methodology click, keyboard, Escape, and focus return.
7. Test light, dark, system, manual toggle, and chart recoloring.
8. Run axe in light desktop, dark desktop, and mobile states with zero serious
   or critical violations.
9. Assert no external requests and no CSP errors.
10. Assert no page overflow at 390 by 844 px.
11. Measure startup against 8,000 ms and switch hard gates from the ADR.
12. Switch panels one hundred times and assert no net runtime resource growth.
13. Assert static HTML contains every panel heading.
14. Capture light desktop, dark desktop, and mobile screenshots.
15. Verify PNG signature, IEND, and exact dimensions.
16. Update README, architecture, usage, components, compatibility, security,
    renderer, CLI, troubleshooting, and release documentation.
17. Add `docs/tabbed-reports-v3.md`.
18. Add `skills/agent-ui-render/references/ui-input-v3.md` and keep it
    on-demand from the main skill.
19. State that tabs are not access control and hidden panel data remains in the
    single file.
20. Validate every complete documentation payload with the real CLI.
21. Keep all existing coverage thresholds and add meaningful new tests.
22. Update local crate and lockfile versions to `0.6.0` only after all feature
    behavior is green.
23. Run the full check from a frozen clean install.
24. Run cargo-dist planning without publishing.
25. Record branch protection, PR merge, benchmark, tag, and release as external
    pending gates.

## Required tests

```bash
make check
dist plan --tag v0.6.0
```

The dist command must be a plan only. Do not pass publishing flags and do not
create a tag.

Run full LSP diagnostics and `lens_diagnostics` in `all` mode before completion.

## Definition of done

- The 11-panel rich HTML works from one CLI command.
- Desktop, mobile, fragment, theme, methodology, and chart interactions pass.
- The 100-switch cleanup assertion passes.
- Light, dark, and mobile axe runs have no serious or critical violations.
- Mobile has no page-level overflow.
- Full and lite bundle budgets remain unchanged.
- Static HTML contains all panels, methodology, a TOC, and one footer.
- Three sanitized screenshots have deterministic dimensions and complete PNG
  markers.
- Documentation and skill examples validate with the real CLI.
- Rust and Vue coverage thresholds are unchanged and pass.
- MSRV, Clippy, Biome, audits, workflow checks, release verification, browser
  smoke, and cargo-dist planning pass.
- Local package versions are consistently `0.6.0`.
- No private data or new dependency entered the diff.
- No push, merge, tag, release, settings change, or paid benchmark occurred.

## Stop conditions

Stop if:

- The predecessor commit is missing or HEAD differs.
- Fixture or screenshot provenance cannot be proven synthetic.
- A performance, coverage, accessibility, CSP, audit, or lint gate would need to
  be weakened.
- Browser fixes require changing the accepted payload contract.
- Branch protection is required for a merge. Report it as an external gate.
- Cargo-dist attempts to publish.
- Any change outside the allowlist is required.

## Completion handoff

Report:

- Final local commit.
- Full `make check` evidence.
- Bundle and startup measurements.
- Screenshot dimensions and hashes.
- Cargo-dist artifact count.
- Remaining external gates.

Do not describe the feature as merged or released.
