# TASK-03: Build the rich Vue renderer

## Metadata

- State: Blocked on `TASK-02`
- `base_commit`: Exact `TASK-02` commit recorded in `PROGRESS.md`
- Depends on: `TASK-02`
- Expected commit:
  `feat(renderer): add accessible v3 report navigation`

## Goal

Render version 3 global content and one active panel with accessible desktop
navigation, a mobile selector, runtime theme control, methodology disclosure,
and governed view spans. Preserve version 1 and version 2 rendering behavior.

## Required skills

- Vue best practices, including all required core references.
- UI and accessibility review guidance.
- LSP navigation and diagnostics.

Before coding, write a brief component map in the task notes. Every new SFC uses
Vue 3 Composition API and typed contracts.

## Allowed paths

- `renderer-vue/src/**`
- `renderer-vue/tests/**`
- `generated/renderer.js`
- `generated/renderer-lite.js`
- `generated/renderer.css`
- `crates/agent-ui-render-core/src/render/assets.rs`
- `crates/agent-ui-render-cli/tests/e2e.rs`
- `docs/v3-implementation/PROGRESS.md`

Within `render/assets.rs`, this task may update only the Vue handoff file list
and assertions needed for new source imports. Nested bundle selection belongs to
`TASK-04`.

## Forbidden paths

- `crates/agent-ui-render-core/src/domain/**`
- `crates/agent-ui-render-core/src/normalize/**`
- `crates/agent-ui-render-core/src/spec/**`
- `crates/agent-ui-render-core/src/validate/**`
- `crates/agent-ui-render-core/src/render/static_html.rs`
- `schemas/**`
- `examples/**`
- `skills/**`
- `.github/**`
- Package dependencies
- Package versions

## Component map

Implement these responsibility boundaries:

- `AgentUiRenderer.vue`: composition root and presentation precedence.
- `ReportContent.vue`: one ordered content collection and heading context.
- `ReportNavigation.vue`: desktop tabs and mobile select presentation.
- `ReportPanel.vue`: tabpanel shell and active mount boundary.
- `MethodologyDisclosure.vue`: disclosure state, keyboard, and focus return.
- `ThemeToggle.vue`: typed presentational toggle.
- `SafeMarkdownContent.vue`: safe AST to VNode rendering.
- `usePanelNavigation.ts`: active ID and fragment synchronization.
- `useThemeControl.ts`: system preference and manual theme actions.
- `view-layout.ts`: pure auto, half, and full layout calculation.

Props flow down and events flow up. Composables return readonly state and
explicit actions.

## Steps

1. Extend TypeScript report, panel, theme, content, and view metadata types.
2. Extract the existing Markdown AST renderer into `SafeMarkdownContent.vue`.
3. Make Markdown heading offsets explicit and renderer-owned.
4. Refactor `MarkdownBlock.vue` to reuse the shared safe renderer.
5. Add heading context to insight, assumption, Markdown, and view cards.
6. Implement active-only panel mounting while keeping every tabpanel shell.
7. Implement automatic activation, roving tabindex, Arrow keys, Home, and End.
8. Implement the labelled mobile select at 640 px and below.
9. Implement exact fragment parsing, invalid fallback, `replaceState`,
   `hashchange`, cleanup, and host opt-out.
10. Use per-instance renderer-owned ARIA IDs.
11. Implement methodology disclosure with persistent mounted target content,
    44 px trigger, Escape, and focus return.
12. Implement theme precedence and system preference tracking.
13. Stop following system preference after a manual toggle.
14. Keep a host theme override authoritative and disable the internal toggle.
15. Rerender mounted Vega views on effective theme change using the same trusted
    spec. Finalize the replaced view and reinstall one keyboard handler.
16. Ensure standalone root background follows the effective theme without
    mutating a Vue handoff host body.
17. Implement `auto`, `half`, and `full` layout, with one column on mobile.
18. Ensure panel switches reset panel chart state but not global chart state.
19. Add reduced-motion styles and print rules for active methodology.
20. Add Vitest coverage for state, keyboard, ARIA, fragments, themes,
    methodology, layout, active mounting, and cleanup.
21. Add the new source files to the handoff allowlist.
22. Generate and commit full, lite, and CSS assets from the frozen install.

## Required tests

```bash
make generate
(cd renderer-vue && bun run typecheck)
(cd renderer-vue && bun run lint)
(cd renderer-vue && bun run test)
bun scripts/check-performance-budgets.ts
cargo test -p agent-ui-render --test e2e --locked
```

Run Vue coverage and confirm existing thresholds remain unchanged. Run LSP and
Lens diagnostics on all changed Vue and TypeScript files.

## Definition of done

- Version 1 and version 2 component tests remain green.
- Desktop tabs and mobile select render mutually exclusive visible controls.
- Fragment and ARIA state stay synchronized.
- Only active panel content mounts.
- Old panel Vega views and observers are cleaned up.
- Theme changes recolor advanced charts through a controlled rerender.
- Host theme override and fragment opt-out are tested.
- Methodology never uses `v-html` and returns focus on Escape.
- Heading hierarchy is correct in global and panel contexts.
- All controls meet 44 px sizing and visible focus requirements.
- Reduced motion is respected.
- No dependency was added.
- Full and lite bundle budgets pass.
- Handoff source contains every imported renderer file.
- Required checks, coverage, and diagnostics pass.

## Stop conditions

Stop if:

- The predecessor commit is missing or HEAD differs.
- Correct theme behavior would require model-authored colors or raw CSS.
- A Router, Pinia, component registry, or runtime dependency appears necessary.
- Vega cannot be finalized before theme or panel replacement.
- Lite gzip exceeds 45,000 bytes.
- Accessibility behavior needs an unresolved contract decision.
- Any change outside the allowlist is required.

## Next task gate

The orchestrator records this task's exact commit in `PROGRESS.md`. `TASK-04`
starts from that commit with a clean working tree.
