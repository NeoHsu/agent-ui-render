from __future__ import annotations

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "sync_version.py"
SPEC = importlib.util.spec_from_file_location("sync_version", SCRIPT)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load {SCRIPT}")
sync_version = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sync_version)


class SyncVersionTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self._write(
            "crates/agent-ui-render-cli/Cargo.toml",
            """[package]
version = "0.6.1"

[dependencies]
agent-ui-render-core = { path = "../agent-ui-render-core", version = "0.6.1" }
""",
        )
        self._write(
            "crates/agent-ui-render-core/Cargo.toml", '[package]\nversion = "0.6.1"\n'
        )
        self._write(
            "Cargo.lock",
            """# generated
[[package]]
name = "agent-ui-render"
version = "0.6.1"

[[package]]
name = "agent-ui-render-core"
version = "0.6.1"
""",
        )
        self._write(
            "skills/agent-ui-render/compatibility.json",
            json.dumps(
                {
                    "schema": "agent-ui-render.skill-compatibility",
                    "version": 1,
                    "skillVersion": "0.6.1",
                    "cli": {
                        "minimumVersion": "0.6.0",
                        "recommendedVersion": "0.6.1",
                    },
                    "inputVersions": [1, 2, 3],
                    "requiredSchemas": ["compact", "compact-v2", "compact-v3"],
                },
                indent=2,
            )
            + "\n",
        )
        self._write("docs/release.md", "```bash\ndist plan --tag v0.6.1\n```\n")

    def _write(self, relative: str, content: str) -> None:
        path = (self.root / relative).resolve()
        if not path.is_relative_to(self.root.resolve()):
            raise ValueError(f"test fixture path escapes its root: {relative}")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)

    def test_check_and_update_keep_all_surfaces_in_lockstep(self) -> None:
        self.assertEqual(sync_version.check_versions(self.root), "0.6.1")
        changed = sync_version.update_versions(self.root, "0.6.2", dry_run=True)
        self.assertEqual(len(changed), 5)
        self.assertEqual(sync_version.check_versions(self.root), "0.6.1")

        changed = sync_version.update_versions(self.root, "0.6.2")
        self.assertEqual(len(changed), 5)
        self.assertEqual(sync_version.check_versions(self.root), "0.6.2")
        cli_manifest = self.root.joinpath(
            "crates/agent-ui-render-cli/Cargo.toml"
        ).read_text()
        self.assertIn('version = "0.6.2" }', cli_manifest)
        manifest = sync_version._read_json_object(
            self.root / "skills/agent-ui-render/compatibility.json"
        )
        self.assertEqual(manifest["cli"]["minimumVersion"], "0.6.0")

    def test_check_reports_drift(self) -> None:
        self._write("docs/release.md", "dist plan --tag v0.7.0\n")
        with self.assertRaisesRegex(ValueError, "surfaces disagree"):
            sync_version.check_versions(self.root)

    def test_reports_invalid_skill_manifest_json(self) -> None:
        self._write("skills/agent-ui-render/compatibility.json", "{not-json}\n")
        with self.assertRaisesRegex(ValueError, "invalid JSON"):
            sync_version.check_versions(self.root)

    def test_reports_missing_skill_manifest(self) -> None:
        self.root.joinpath("skills/agent-ui-render/compatibility.json").unlink()
        with self.assertRaisesRegex(ValueError, "cannot read"):
            sync_version.check_versions(self.root)

    def test_rejects_invalid_semantic_version(self) -> None:
        with self.assertRaisesRegex(ValueError, "invalid semantic version"):
            sync_version.update_versions(self.root, "version-next")


if __name__ == "__main__":
    unittest.main()
