# Changelog

All notable changes to `agent-ui-render` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Added `render teams` Adaptive Cards and a Bot adapter for user-specific
  form reviews, with optional trusted HTTPS image binding and no hosting.
- Added offline `render png` charts, `render discord` message and attachment
  output, and an optional Discord Bot adapter for private form review.
- Added Cargo dependency policy, source-tree secret scanning, GitHub Actions security auditing,
  discoverable pinned development tools, and repository contract tests.
- Added direct coverage for trusted Vega compilation, keyboard accessibility, chart data sizing,
  semantic chart selection, and host-driven Vega themes.
- Added fail-closed SHA-256 verification to the generated PowerShell installer and checksums plus
  provenance attestations for global release artifacts.
- Added contributor guidance, issue forms, a pull-request contract checklist, and a code of conduct.

### Changed

- Split CI into parallel quality, renderer, coverage, integration, MSRV, workflow-security, and
  cross-platform jobs; removed unnecessary Bun setup from native runtime jobs.
- Reused pinned prebuilt CI tools instead of repeatedly compiling cargo-audit, cargo-llvm-cov, and
  cargo-dist from source.
- Centralized browser CDP smoke infrastructure and shared compact/normalized validation invariants
  without changing runtime output or diagnostics.
- Raised Vue coverage floors to preserve the expanded test baseline and separated breaking
  Dependabot updates from grouped patch/minor updates.
- Split CLI commands, shared validators, native chart models, benchmark orchestration, browser smoke
  scenarios, and e2e tests into focused modules while preserving CLI artifacts and diagnostics.

### Security

- Updated Vue, Vite, Vitest, happy-dom, and their locked dependencies to address
  renderer build and test advisories. Rebuilt the embedded Vue bundles.

## [0.6.2] - 2026-07-30

### Fixed

- Added quantitative labels to chart values while preserving governed formatting.

### Documentation

- Clarified report-legibility guidance in the bundled agent Skill.

## [0.6.1] - 2026-07-29

### Added

- Added the CLI/Skill compatibility handshake and discovery checks.

### Fixed

- Aligned agent guidance with the CLI contract and enforced schema parity in Skill documentation.

## [0.6.0] - 2026-07-28

### Added

- Added compact v3 multi-panel reports, accessible desktop/mobile navigation, static expansion,
  deterministic panel planning, schema coverage, and complete release delivery gates.
