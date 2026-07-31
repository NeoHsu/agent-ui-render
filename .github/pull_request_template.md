## Summary

<!-- What user, agent, or maintainer problem does this solve? -->

## Changes

-

## Validation

- [ ] `make lint`
- [ ] `make test`
- [ ] `make security-check`
- [ ] `make workflow-security-check` when GitHub automation changed
- [ ] `make msrv` when dependencies or Rust language features changed
- [ ] `make check`, or any omitted release-quality gate is explained below

## Public contract review

- [ ] Compact input, normalized output, `ui.spec`, and diagnostics are unchanged, or the compatibility impact is documented.
- [ ] Rust wire/domain types, validators, normalizers, JSON Schemas, examples, and `skills/agent-ui-render/` agree.
- [ ] CLI commands and flags are unchanged, or `docs/cli-reference.md` and command examples were updated.
- [ ] Renderer behavior is unchanged, or Vue tests, generated assets, static rendering, accessibility, CSP, and interaction coverage were updated where applicable.
- [ ] Release-coupled versions remain synchronized (`make version-check`).

## Security and delivery

- [ ] No credentials, private data, generated build directories, or temporary artifacts are committed.
- [ ] Payload-controlled HTML, Markdown, URLs, colors, and chart data still pass through trusted validation and rendering boundaries.
- [ ] `generated/renderer-lite.js`, `generated/renderer.js`, and `generated/renderer.css` match the frozen Vue build when renderer source changed.
- [ ] Bundle, output-size, startup, and resource-cleanup limits remain enforced or their reviewed changes are documented.

## Documentation

- [ ] `CHANGELOG.md` was updated under **Unreleased** for user-visible or operational changes.
- [ ] User, maintainer, architecture, schema, example, and agent Skill documentation was updated where applicable.
- [ ] Not-applicable checklist items are explained in the summary.
