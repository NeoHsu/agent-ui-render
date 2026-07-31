# ADR 0002: Runtime boundaries and quality gates

- Status: Accepted
- Date: 2026-07-31

## Context

`agent-ui-render` combines a native Rust runtime, a Vue authoring environment, checked-in generated
assets, public JSON contracts, and an agent Skill. A change can compile while still drifting from a
schema, generated bundle, CLI reference, security policy, or release artifact.

The sibling `atla` project demonstrates two useful patterns: keep transport/generated details behind
a hand-written core boundary, and encode repository contracts in repeatable local and CI tools rather
than relying on review prose alone. This project has different domain needs, so its generated Vue
assets should not become additional Rust crates, but the same dependency direction and fail-closed
gates apply.

## Decision

1. `agent-ui-render-cli` remains an application shell for argument parsing, file IO, output, and exit
   classification. Runtime semantics stay in `agent-ui-render-core`; the core must not depend on the
   CLI.
2. Compact wire values are validated and normalized into the hand-written `domain::Report` boundary
   before planning or rendering. Browser-facing code consumes trusted normalized data, never raw
   payload-authored HTML, CSS, JavaScript, or Vega specifications.
3. `renderer-vue/src` is a build-time authoring system. Frozen Bun/Vite builds produce
   `generated/renderer-lite.js`, `generated/renderer.js`, and `generated/renderer.css`; Rust embeds
   those files so the installed runtime has no Node, Bun, npm, or Vue dependency.
4. Rust behavior is authoritative. Schemas, examples, CLI docs, generated assets, and
   `skills/agent-ui-render/` are checked mirrors and must move with their source contract.
5. The Makefile remains the portable task interface. `mise.toml` pins and exposes convenience tools
   and must stay version-aligned with CI.
6. Local and CI gates include secret scanning, Cargo license/source/advisory policy, RustSec and Bun
   audits, format/lint, tests, coverage, MSRV, generated-asset parity, documentation contracts,
   interaction smoke, and release verification.
7. CI may use `sccache` and `cargo-nextest` to reduce feedback time, but portable `cargo test` and
   Make targets remain supported. Release workflows repeat security gates and attest global as well
   as platform-specific artifacts.

## Consequences

- Domain-specific `atla` generated API crates and operation registries are not copied; they solve
  network and mutation-policy problems that this project does not have.
- CLI code can orchestrate core APIs but cannot become a second implementation of validation,
  normalization, planning, or rendering semantics.
- Renderer source changes require committed generated-asset changes from the frozen build.
- New dependencies must pass `cargo deny check`, advisory audits, and secret scanning before release.
- Tool-version or workflow drift fails repository tooling tests instead of being discovered during a
  release.
- The full pull-request gate is intentionally slower than focused inner-loop tasks; contributors can
  use the narrower `mise` or Make targets while iterating.
