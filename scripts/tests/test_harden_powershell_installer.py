from __future__ import annotations

import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "harden-powershell-installer.py"
SPEC = importlib.util.spec_from_file_location("harden_powershell_installer", SCRIPT)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load {SCRIPT}")
hardener = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(hardener)


class HardenPowerShellInstallerTests(unittest.TestCase):
    def test_adds_fail_closed_archive_checksum_verification(self) -> None:
        hardened = hardener.harden_source(
            "before\n" + hardener.DOWNLOAD_MARKER + "after\n"
        )
        self.assertIn('$wc.downloadFile("$url.sha256", $checksum_path)', hardened)
        self.assertIn("Get-FileHash -Algorithm SHA256", hardened)
        self.assertIn("^[0-9a-f]{64}$", hardened)
        self.assertIn("checksum verification failed", hardened)
        self.assertIn(
            "Remove-Item -Force -ErrorAction SilentlyContinue $checksum_path",
            hardened,
        )
        self.assertNotIn(hardener.DOWNLOAD_MARKER + "after", hardened)

    def test_rejects_missing_or_ambiguous_download_marker(self) -> None:
        for source, expected_count in (
            ("no marker\n", 0),
            (hardener.DOWNLOAD_MARKER * 2, 2),
        ):
            with self.subTest(expected_count=expected_count), self.assertRaisesRegex(
                ValueError,
                f"found {expected_count}",
            ):
                hardener.harden_source(source)


if __name__ == "__main__":
    unittest.main()
