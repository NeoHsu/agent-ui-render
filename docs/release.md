# Release

The release layout follows the `atla` pattern: Rust workspace, dedicated CLI and
core crates, `cargo-dist` installers, and generated Vue assets embedded before
publishing.

## Release flow

```text
+------------------------------+
| Maintainer prepares release  |
+--------------+---------------+
               |
               v
+------------------------------+
| make check passes locally    |
+--------------+---------------+
               |
               v
+------------------------------+
| generated/renderer.*         |
| committed with source        |
+--------------+---------------+
               |
               v
+------------------------------+
| Push version tag             |
+--------------+---------------+
               |
               v
+------------------------------+
| GitHub release workflow      |
+--------------+---------------+
               |
               v
+------------------------------+
| tests, security, MSRV, smoke |
+--------------+---------------+
               |
               v
+------------------------------+
| cargo-dist build/upload      |
+--------------+---------------+
               |
               v
+------------------------------+
| GitHub Release artifacts     |
+------------------------------+
```

## Before tagging

Move reviewed **Unreleased** changelog entries into the new version section,
then update every release-coupled version surface through one command and review
the diff. The minimum compatible CLI in the Skill manifest changes only when
contract support actually changes.

```bash
python3 scripts/sync_version.py <version> --dry-run
python3 scripts/sync_version.py <version>
python3 scripts/sync_version.py --check
```

Preferred local command:

```bash
make check
```

Equivalent expanded commands:

<!-- markdownlint-disable MD013 -->

```bash
cd renderer-vue
rm -rf node_modules
bun install --frozen-lockfile
bun run typecheck
bun run lint
bun run coverage
bun run build
bun audit

cd ..
gitleaks dir --redact --no-banner .
cargo deny check
cargo audit
cargo +1.91.0 check --workspace --all-targets --locked
cargo fmt --all -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo test --workspace --locked
python3 -m unittest discover -s benchmarks/token_ab -t . -p 'test_*.py'
python3 -m unittest discover -s scripts/tests -p 'test_*.py'
cargo llvm-cov \
  --workspace \
  --all-targets \
  --locked \
  --summary-only \
  --fail-under-lines 80 \
  --fail-under-functions 80
bun scripts/check-performance-budgets.ts
python3 scripts/sync_version.py --check
./scripts/check-generated.sh
./scripts/check-workflows.sh
zizmor --persona pedantic --min-severity medium --min-confidence medium .
./scripts/check-cli-docs.sh
./scripts/check-doc-examples.sh
./scripts/capture-v3-showcase.sh --verify-only
./scripts/verify-release.sh
./scripts/interaction-smoke.sh
```

<!-- markdownlint-enable MD013 -->

The release binary should include `generated/renderer-lite.js`,
`generated/renderer.js`, and `generated/renderer.css` through `include_str!`; no
runtime `node_modules` are needed. A clean frozen renderer install and
`scripts/check-generated.sh` prove that committed assets match that dependency
graph; stale nested packages must not influence a release build.
`scripts/verify-release.sh` builds the release
binary, verifies package/binary/tag/Skill manifest version agreement, runs the
strict Skill compatibility check, validates bundled schemas as JSON and all
examples, then normalizes/plans an example and renders
HTML/static HTML smoke artifacts. `make check` also enforces raw/gzip renderer
budgets, Rust and Vue coverage thresholds, a measured browser chart-readiness
threshold, v1 lite-bundle mounting, deterministic v3 screenshot markers and
dimensions, v3 tabs/hash/mobile/theme/methodology/axe/CSP/no-network checks, a
100-switch resource cleanup assertion, and a self-test of the distribution
artifact verifier.

For the v0.6 contract boundary, also verify the fully synthetic
`examples/v3-tabbed-fleet.input.json` through rich, static, and Vue handoff
outputs. Static output must include all 11 panel headings, open methodology, a
TOC, and one footer; the rich browser gate must remain within the fixed bundle
and interaction budgets.

Plan cargo-dist locally without publishing or creating a tag:

```bash
dist plan --tag v0.6.2
```

Review the planned artifact matrix. Do not pass publish/upload flags in this
readiness step.

## Tag release

```bash
version="$(
  cargo metadata --no-deps --format-version 1 |
    jq -r '.packages[] | select(.name == "agent-ui-render") | .version'
)"
git tag "v$version"
git push origin "v$version"
```

The privileged release workflow reruns the source-tree secret scan, Cargo
dependency policy, Vue typechecks/tests/builds, generated asset drift checks,
Rustfmt, Clippy, Rust 1.91 compatibility, all Rust tests, dependency audits,
documentation/example checks, release smoke verification, browser interaction
smoke, and committed screenshot verification before installing the checksum-
verified `cargo-dist` binary. Pull requests to
the release workflow build and upload every configured platform artifact without
publishing it. Tag builds publish only after all platform builds succeed.

## Release artifact expectations

```text
+-------------------------------+
| GitHub Release                |
+---------------+---------------+
                |
      +---------+---------+-------------------+
      |                   |                   |
      v                   v                   v
+-------------+   +---------------+   +----------------+
| installer   |   | installer.ps1 |   | target archives|
| macOS/Linux |   | Windows       |   | native binaries|
+-------------+   +---------------+   +--------+-------+
                                               |
                                               v
                                      +----------------+
| checksums      |
| attestations   |
| release info   |
+----------------+
```

Configured targets live in `dist-workspace.toml`. Each local platform artifact
receives a GitHub build-provenance attestation. Verify a downloaded archive with:

```bash
gh attestation verify <archive> --repo NeoHsu/agent-ui-render
```

Before upload, each cargo-dist archive is checked for unsafe member paths and the
expected binary. Archives matching the runner platform execute `--version` and a
bundled-schema smoke. The global shell and PowerShell installers must both exist
and pass their native syntax parsers. Release CI patches cargo-dist's PowerShell
installer to download the archive's `.sha256` sidecar from the same release,
validate its shape, compare it with `Get-FileHash`, and fail closed before
extraction. Tool installers and GitHub Actions are version/checksum or commit-SHA
pinned, and Zizmor audits workflow security separately from syntax validation.

The global release artifacts also include `agent-ui-render.spdx.json`, generated
from the pinned Rust and Vue dependency manifests with pinned Syft tooling, plus
`agent-ui-render.spdx.json.sha256`. Global installers, manifests, and the SBOM are
covered by a separate build-provenance attestation in addition to the
platform-specific archive attestations. Review the SBOM alongside its checksum
and provenance before publishing.

## Signing and notarization blockers

Platform-native signing is intentionally not represented as complete:

- macOS Developer ID signing and notarization require an active Apple Developer
  team, a Developer ID Application certificate/private key, and App Store Connect
  notarization credentials.
- Windows Authenticode requires an organization-controlled code-signing
  certificate/private key or approved managed signing service credentials.

Those external identities and secrets are not available in this repository, so
both items remain release blockers for a policy that requires OS trust dialogs
to identify a verified publisher. A maintainer must provide the credentials,
secret-storage policy, certificate rotation/revocation procedure, and approval to
enable signing. Checksums, GitHub provenance attestations, and the SBOM remain in
place, but they are not substitutes for platform signing. Do not add test,
self-signed, or placeholder credentials to the release workflow.

See also `docs/compatibility.md` and `docs/security-model.md` before changing
payload contracts or security-sensitive rendering behavior.
