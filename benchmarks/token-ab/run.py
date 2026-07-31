#!/usr/bin/env python3
"""Compatibility launcher for the importable token A/B benchmark package."""

from __future__ import annotations

import runpy
import sys
from pathlib import Path


def main() -> None:
    project_root = Path(__file__).resolve().parents[2]
    if str(project_root) not in sys.path:
        sys.path.insert(0, str(project_root))
    runpy.run_module("benchmarks.token_ab.cli", run_name="__main__")


if __name__ == "__main__":
    main()
