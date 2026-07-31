# Contributing to agent-ui-render

Thank you for improving `agent-ui-render`. Agents and automation consume its compact payloads,
normalized JSON, diagnostics, generated assets, and rendered artifacts, so deterministic behavior
and machine-readable contracts are part of the public API.

## Development setup

```bash
mise trust
mise install
rustup toolchain install 1.91.0 --profile minimal
make setup
make generate
```

Use focused checks while iterating:

| Command | Purpose |
| --- | --- |
| `mise run test:rust` | Rust workspace tests |
| `mise run test:nextest` | Parallel Rust tests plus doctests |
| `mise run vue-test` | Vue tests and coverage |
| `mise run contract:check` | Version, CLI docs, examples, Skill, and workflow contracts |
| `mise run security` | Secret, dependency-policy, and advisory checks |
| `mise run workflow:security` | GitHub Actions security audit |
| `mise run check:pr` | Complete deterministic pull-request gate |

The portable equivalent is `make pr-check`. See [`docs/development.md`](docs/development.md) for
subsystem workflows and [`docs/architecture.md`](docs/architecture.md) for dependency direction.

## Architecture boundaries

- `agent-ui-render-cli` owns argument parsing, file IO, output, and exit classification.
- `agent-ui-render-core` owns parsing, validation, normalization, planning, and rendering semantics.
- Compact input must cross the validated `domain::Report` boundary before browser rendering.
- `renderer-vue/src` is build-time authoring source. Commit matching `generated/renderer-lite.js`,
  `generated/renderer.js`, and `generated/renderer.css` whenever its output changes.
- Rust is authoritative; JSON Schemas, examples, CLI docs, and `skills/agent-ui-render/` are checked
  mirrors that must change with the contract.

Do not add raw payload-authored HTML, CSS, JavaScript, or Vega specifications to the supported
contract. Host configuration is trusted policy; payload fields are not.

## Pull requests

Keep changes focused and add success and failure coverage. Fill every applicable section of
`.github/pull_request_template.md` and explain omitted gates. Before opening a PR:

1. run `mise run check:pr`;
2. update `CHANGELOG.md` under **Unreleased** for user-visible or operational changes;
3. update every affected schema, example, document, and agent Skill reference;
4. review generated renderer and release artifacts rather than committing build directories;
5. avoid credentials, private report data, unpublished benchmark prompts, and temporary files.

For a Rust-only module split, preserve APIs and diagnostics and prove rendered artifact parity. For
Vue changes, keep components focused, use typed props/events, and retain browser accessibility,
CSP, no-network, startup, and cleanup gates.

## Security reports

Report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md). Never put a working
exploit, credential, or private report payload in a public issue.
