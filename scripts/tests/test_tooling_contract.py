from __future__ import annotations

import unittest
from pathlib import Path

import tomllib

ROOT = Path(__file__).resolve().parents[2]
MISE_CONFIG = ROOT / "mise.toml"
CI_WORKFLOW = ROOT / ".github" / "workflows" / "ci.yml"
RELEASE_WORKFLOW = ROOT / ".github" / "workflows" / "release.yml"
MAKEFILE = ROOT / "Makefile"
VITEST_CONFIG = ROOT / "renderer-vue" / "vitest.config.ts"
DEPENDABOT_CONFIG = ROOT / ".github" / "dependabot.yml"


class ToolingContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.config = tomllib.loads(MISE_CONFIG.read_text(encoding="utf-8"))
        cls.ci = CI_WORKFLOW.read_text(encoding="utf-8")
        cls.release = RELEASE_WORKFLOW.read_text(encoding="utf-8")
        cls.makefile = MAKEFILE.read_text(encoding="utf-8")
        cls.vitest = VITEST_CONFIG.read_text(encoding="utf-8")
        cls.dependabot = DEPENDABOT_CONFIG.read_text(encoding="utf-8")

    def test_expected_development_tasks_are_registered(self) -> None:
        expected = {
            "audit",
            "check:pr",
            "contract:check",
            "coverage",
            "deny",
            "fmt",
            "lint",
            "msrv",
            "sccache:stats",
            "security",
            "security:secrets",
            "test",
            "test:nextest",
            "test:rust",
            "verify-release",
            "vue-build",
            "vue-test",
            "workflow:security",
        }
        tasks = self.config["tasks"]
        self.assertFalse(expected - tasks.keys())
        for dangerous_name in ("publish", "release", "tag"):
            self.assertNotIn(dangerous_name, tasks)

    def test_ci_tool_versions_match_mise(self) -> None:
        tools = self.config["tools"]
        expected_fragments = (
            f'GITLEAKS_VERSION: "{tools["gitleaks"]}"',
            f'cargo-audit@{tools["cargo:cargo-audit"]}',
            f'cargo-deny@{tools["cargo:cargo-deny"]}',
            f'cargo-llvm-cov@{tools["cargo:cargo-llvm-cov"]}',
            f'cargo-nextest@{tools["cargo:cargo-nextest"]}',
            f'version: "v{tools["sccache"]}"',
            f'version: {tools["zizmor"]}',
        )
        for fragment in expected_fragments:
            self.assertIn(fragment, self.ci)
        self.assertEqual(
            self.ci.count("uses: oven-sh/setup-bun@"),
            self.ci.count(f"bun-version: {tools['bun']}"),
        )
        self.assertEqual(
            self.ci.count("uses: actions/setup-python@"),
            self.ci.count(f'python-version: "{tools["python"]}"'),
        )
        self.assertNotIn('python-version: "3.13"', self.release)
        self.assertEqual(
            self.release.count("uses: actions/setup-python@"),
            self.release.count(f'python-version: "{tools["python"]}"'),
        )
        self.assertIn('CARGO_INCREMENTAL: "0"', self.ci)
        self.assertIn("RUSTC_WRAPPER: sccache", self.ci)
        for job in ("quality", "renderer", "coverage", "integration"):
            self.assertIn(f"\n  {job}:\n", self.ci)
        platform_job = self.ci.split("\n  platform-test:\n", 1)[1]
        self.assertIn("oven-sh/setup-bun", platform_job)
        self.assertIn(f"bun-version: {tools['bun']}", platform_job)
        self.assertIn("working-directory: renderer-vue", platform_job)
        self.assertIn("bun install --frozen-lockfile", platform_job)

    def test_release_repeats_security_gates(self) -> None:
        tools = self.config["tools"]
        for fragment in (
            f'GITLEAKS_VERSION: "{tools["gitleaks"]}"',
            f'cargo-deny@{tools["cargo:cargo-deny"]}',
            "gitleaks dir --redact --no-banner .",
            "cargo deny check",
            "cargo audit",
            "scripts/harden-powershell-installer.py",
            "matrix.install_dist.run",
        ):
            self.assertIn(fragment, self.release)
        for source_install in (
            "cargo install cargo-audit",
            "cargo install cargo-dist",
            "cargo install cargo-llvm-cov",
        ):
            self.assertNotIn(source_install, self.release)

    def test_local_gate_includes_security_policy(self) -> None:
        for fragment in (
            "security-check: secrets-check deny audit",
            "gitleaks dir --redact --no-banner .",
            "cargo deny check",
            "check: generated-check",
            "security-check lint msrv test coverage",
            "workflow-security-check",
            "zizmor --persona pedantic",
        ):
            self.assertIn(fragment, self.makefile)
        self.assertTrue((ROOT / ".gitleaks.toml").is_file())
        self.assertTrue((ROOT / "deny.toml").is_file())

    def test_vue_coverage_floor_is_ratcheted(self) -> None:
        for threshold in (
            "statements: 80",
            "branches: 60",
            "functions: 82",
            "lines: 85",
        ):
            self.assertIn(threshold, self.vitest)

    def test_breaking_dependency_updates_remain_separate(self) -> None:
        self.assertIn("rust-patch-updates", self.dependabot)
        self.assertIn("rust-minor-updates", self.dependabot)
        self.assertIn("renderer-patch-updates", self.dependabot)
        self.assertIn("renderer-minor-updates", self.dependabot)
        self.assertIn("github-actions-non-major", self.dependabot)
        self.assertNotIn("rust-dependencies:", self.dependabot)
        self.assertNotIn("renderer-dependencies:", self.dependabot)

    def test_community_contract_files_exist(self) -> None:
        for relative in (
            "CHANGELOG.md",
            "CODE_OF_CONDUCT.md",
            "CONTRIBUTING.md",
            ".github/ISSUE_TEMPLATE/bug_report.yml",
            ".github/ISSUE_TEMPLATE/feature_request.yml",
            ".github/ISSUE_TEMPLATE/config.yml",
            ".github/pull_request_template.md",
        ):
            self.assertTrue(ROOT.joinpath(relative).is_file(), relative)


if __name__ == "__main__":
    unittest.main()
