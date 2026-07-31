#!/usr/bin/env python3
"""Add mandatory archive SHA-256 verification to cargo-dist's PowerShell installer."""

from __future__ import annotations

import sys
from pathlib import Path

DISTRIBUTION_DIRECTORY = Path("target/distrib")
INSTALLER_NAME = "agent-ui-render-installer.ps1"
DOWNLOAD_MARKER = "  $wc.downloadFile($url, $dir_path)\n"
HARDENED_DOWNLOAD = """  $wc.downloadFile($url, $dir_path)

  # cargo-dist 0.31 verifies archives in the shell installer but not PowerShell.
  # Fetch the release sidecar from the same authenticated origin and fail closed.
  $checksum_path = "$dir_path.sha256"
  $wc.downloadFile("$url.sha256", $checksum_path)
  $checksum_text = (Get-Content -Raw -Path $checksum_path).Trim()
  $expected_checksum = ($checksum_text -split '\\s+')[0].ToLowerInvariant()
  if ($expected_checksum -notmatch '^[0-9a-f]{64}$') {
    Remove-Item -Force -ErrorAction SilentlyContinue $dir_path, $checksum_path
    throw "ERROR: invalid SHA-256 checksum sidecar for $artifact_name"
  }
  $actual_checksum = (Get-FileHash -Algorithm SHA256 -Path $dir_path).Hash.ToLowerInvariant()
  if ($actual_checksum -ne $expected_checksum) {
    Remove-Item -Force -ErrorAction SilentlyContinue $dir_path, $checksum_path
    throw "ERROR: SHA-256 checksum verification failed for $artifact_name"
  }
  Remove-Item -Force -ErrorAction SilentlyContinue $checksum_path
"""


def harden_source(source: str) -> str:
    marker_count = source.count(DOWNLOAD_MARKER)
    if marker_count != 1:
        raise ValueError(
            "expected exactly one cargo-dist archive download marker, "
            f"found {marker_count}"
        )
    return source.replace(DOWNLOAD_MARKER, HARDENED_DOWNLOAD)


def main() -> int:
    distribution_root = (Path.cwd() / DISTRIBUTION_DIRECTORY).resolve()
    installer_path = (distribution_root / INSTALLER_NAME).resolve()
    if not installer_path.is_relative_to(distribution_root):
        raise ValueError("PowerShell installer path escapes target/distrib")
    source = installer_path.read_text(encoding="utf-8")
    installer_path.write_text(
        harden_source(source),
        encoding="utf-8",
        newline="\n",
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError) as error:
        sys.stderr.write(f"failed to harden PowerShell installer: {error}\n")
        raise SystemExit(1) from error
