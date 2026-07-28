# Compact v3 implementation progress

## Pinned state

- Integration branch: `feat/v3-contract`
- Initial base:
  `482c3f864f92d9392081c660ddf45ea625d3a458`
- Base release: `v0.5.1`
- Source Gist revision:
  `7d5b86d54138a3a32eb5b631219b1f9f5ec467d8`
- Source Gist SHA-256:
  `70b6c554c905598378e136457a9074f247702e4bc12cf1ab960f01cc5af51803`
- Target release: `v0.6.0`

Do not add machine-specific absolute paths, credentials, private report data, or
paid benchmark prompts to this file.

## Task ledger

| Task | State | Completion commit | Gate |
| --- | --- | --- | --- |
| `TASK-00` | Completed | `df0d312c58b275fae614e3f6b64d74fe9a0cb01c` | None |
| `TASK-01` | Completed | `11272ae86e07b706aa7f65723a6be3d620116a9d` | None |
| `TASK-02` | Completed | `4d72d61c9b61c4c1676a74cc6cb4d22a36e8e06b` | None |
| `TASK-03` | Completed | `21cdbcdac9386cca52fd5f45dfe41a3e3f213cfd` | None |
| `TASK-04` | Completed | `b5d3a93514de8ffd6ab70afc06bcc2f14fff8586` | None |
| `TASK-05` | Completed locally; commit pending | Pending | None |

The orchestrator replaces `Pending` with exact commit hashes between tasks. An
implementation agent must stop rather than infer a missing hash.

### `TASK-05` completion evidence

- Frozen clean install: `bun install --frozen-lockfile` succeeded with Bun
  1.3.14.
- Full local gate: `make check` passed without changing coverage, lint,
  security, accessibility, CSP, or performance thresholds.
- Browser gate: existing v2 startup 1,194/8,000 ms; v3 startup 324/8,000 ms,
  legacy panel switch 38/1,000 ms, and advanced switch 32/2,000 ms.
- Version 3 browser assertions cover 11 labels/headings, direct fragments,
  replacement history, tabs, mobile selection, methodology focus, runtime and
  system themes, Vega recoloring, light/dark/mobile axe, no network, CSP,
  390x844 overflow, and 100-switch resource cleanup.
- Bundles: full 891,445/1,000,000 raw and 308,134/350,000 gzip bytes; lite
  110,902/125,000 raw and 40,342/45,000 gzip bytes.
- Screenshots: light 1600x1800
  `350bf813034b39567802c8fdc9afd4a25a974f92f08855b60c84a20c7e4d19b2`;
  dark 1600x1800
  `fa655b6ed507ac9746fe681a4ca6c634b7953aeec4f4dd9708ede97c05092942`;
  mobile 390x844
  `7066eae8a34ba70b153fa35fe19bad93ad690c6e317a94c9805b70588ffab29a`.
- `dist plan --tag v0.6.0` passed and planned 15 cargo-dist artifacts across
  five platform archives plus installers, source, and checksums. It did not
  build, upload, publish, or tag.
- Local package metadata and lockfile report `agent-ui-render 0.6.0` and
  `agent-ui-render-core 0.6.0`.
- Repository skill mechanical audit passed; v3 details remain on demand in
  `references/ui-input-v3.md`.

### `TASK-03` component notes

- `AgentUiRenderer` composes global content, navigation, panels, and presentation
  precedence.
- `ReportContent` owns governed block order and heading context; `ReportPanel`
  owns the active mount boundary while every tabpanel shell remains present.
- `ReportNavigation`, `MethodologyDisclosure`, and `ThemeToggle` own accessible
  presentation; `usePanelNavigation` and `useThemeControl` own state and
  lifecycle actions.
- `SafeMarkdownContent` is the single safe AST renderer, and `view-layout` is a
  pure governed span resolver.

## Contract review

The proposed ADR records these decisions for maintainer acceptance:

- [x] Version 3 remains additive and versions 1 and 2 stay closed.
- [x] Panel emptiness and duplicate-label comparison are deterministic.
- [x] `info` and `span` apply only to outermost report view tuples.
- [x] Dynamic theme changes rerender mounted Vega views safely.
- [x] Dynamic static output uses the configured light theme.
- [x] Fixed static output preserves its fixed theme.
- [x] Rich print covers the active panel; static output covers all panels.
- [x] Runtime theme control conflicts with non-empty trusted theme tokens.
- [x] Heading context is explicit in Rust and Vue renderers.
- [x] Fragment sync supports external hash changes and host opt-out.
- [x] Performance and screenshot gates use the recorded fixed values.
- [x] Partial tasks are not merged to `main`.

The maintainer accepted ADR 0001 on 2026-07-28. `TASK-01` may start after the
exact `TASK-00` commit is supplied as its base.

## Baseline evidence

The initial base has the following verified evidence:

- CI run `30288836195`: success.
- Release run `30289508521`: success.
- GitHub Release `v0.5.1`: 17 assets.
- Rust source diagnostics: no errors.
- Vue and TypeScript source diagnostics: no errors.
- Full bundle: 878,625 raw and 304,289 gzip bytes.
- Lite bundle: 97,400 raw and 36,196 gzip bytes.
- Generated assets match the base commit.

## External gates

These gates are outside coding-agent authority:

- [x] Maintainer accepts ADR 0001.
- [ ] `main` branch protection or an equivalent ruleset is enabled.
- [ ] Final implementation branch is pushed.
- [ ] Protected pull request is reviewed and merged.
- [ ] Any paid benchmark receives an explicit budget approval.
- [ ] `v0.6.0` tag and GitHub Release receive explicit approval.
- [ ] Published artifacts are downloaded and independently verified.

Current repository inspection found no branch protection and no active ruleset.
Do not change that state without explicit authorization.

## Update template

Use this block when handing a completed task to the orchestrator:

```text
Task:
Base commit:
Completion commit:
Changed paths:
Checks passed:
Diagnostics:
Measured budgets:
Deferred findings:
External gates touched: none
Push/merge/tag/release/settings changes: none
```
