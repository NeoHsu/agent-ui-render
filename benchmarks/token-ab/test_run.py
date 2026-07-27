import argparse
import json
import tempfile
import unittest
from pathlib import Path

import run as benchmark


class BenchmarkHarnessTests(unittest.TestCase):
    def test_publish_aggregate_writes_sanitized_manifest(self) -> None:
        target = benchmark.ROOT / "target"
        target.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=target) as temporary:
            root = Path(temporary)
            workspace = root / "workspace"
            publish_dir = root / "published"
            workspace.mkdir()
            (workspace / "benchmark.json").write_text(
                json.dumps({"metadata": {"skill_path": str(benchmark.SKILL_DIR)}})
            )
            (workspace / "analysis-notes.json").write_text("[]\n")
            (workspace / "benchmark.md").write_text("# test\n")

            benchmark.publish_aggregate(workspace, publish_dir)

            published = json.loads((publish_dir / "benchmark.json").read_text())
            self.assertEqual(
                published["metadata"]["skill_path"], "skills/agent-ui-render"
            )
            manifest = json.loads((publish_dir / "manifest.json").read_text())
            self.assertTrue(manifest["project_commit"])
            self.assertIsInstance(manifest["working_tree_clean"], bool)
            self.assertEqual(
                manifest["project_commit_is_exact"], manifest["working_tree_clean"]
            )
            self.assertFalse(manifest["raw_model_responses_included"])
            self.assertFalse(Path(manifest["source_workspace"]).is_absolute())
            self.assertEqual(
                sorted(manifest["published_files"]),
                ["analysis-notes.json", "benchmark.json", "benchmark.md"],
            )

    def test_publish_aggregate_rejects_workspace_as_destination(self) -> None:
        target = benchmark.ROOT / "target"
        target.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(dir=target) as temporary:
            workspace = Path(temporary)
            with self.assertRaises(SystemExit):
                benchmark.publish_aggregate(workspace, workspace)

    def test_project_output_path_rejects_outside_destination(self) -> None:
        with self.assertRaises(SystemExit):
            benchmark.project_output_path(
                Path("/tmp/outside-agent-ui-render"), "--publish-dir"
            )

    def test_run_limits_enforce_theoretical_api_spend_cap(self) -> None:
        limits = argparse.Namespace(
            repetitions=3,
            max_workers=4,
            max_attempts=2,
            max_budget_usd=0.1,
            max_total_budget_usd=12.0,
        )
        self.assertAlmostEqual(benchmark.validate_run_limits(limits, 60), 12.0)
        limits.max_total_budget_usd = 11.99
        with self.assertRaises(SystemExit):
            benchmark.validate_run_limits(limits, 60)
        limits.max_total_budget_usd = 12.0
        limits.max_workers = 0
        with self.assertRaises(SystemExit):
            benchmark.validate_run_limits(limits, 60)


if __name__ == "__main__":
    unittest.main()
