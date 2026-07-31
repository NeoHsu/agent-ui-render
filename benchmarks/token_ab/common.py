"""Shared configuration and input helpers for the token A/B benchmark."""

from __future__ import annotations

import argparse
import html
import json
import math
import re
import shutil
import threading
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
CASES_PATH = ROOT / "benchmarks" / "token-ab" / "cases.json"
SKILL_DIR = ROOT / "skills" / "agent-ui-render"
DEFAULT_WORKSPACE = ROOT / "target" / "token-ab" / "formal-sonnet-5" / "iteration-1"
CONFIG_NAMES = {"with_skill": "agent-ui-render", "without_skill": "direct-html"}
PRINT_LOCK = threading.Lock()

DIRECT_SYSTEM = """You are a deterministic report artifact generator.
Create a complete, polished, browser-openable, self-contained HTML document from the user's supplied facts.
Return only the HTML document, beginning with <!doctype html> or <html> and ending with </html>. Do not use Markdown fences or commentary.
Use inline CSS and, only when useful, inline JavaScript. Do not use external scripts, stylesheets, fonts, images, CDNs, network requests, or data not supplied by the user.
Represent requested charts directly in the document with inline SVG, canvas, or governed HTML/CSS. Include every supplied metric and every supplied dataset row. Preserve all values, units, caveats, and business meaning exactly. Escape untrusted text and do not use unsafe HTML injection APIs.
"""


def normalize_space(value: str) -> str:
    return " ".join(html.unescape(value).split())


def read_json_file(path: Path) -> Any:
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError) as error:
        raise RuntimeError(f"failed to read JSON from {path}: {error}") from error


def safe_int(value: Any) -> int:
    try:
        return int(value)
    except (TypeError, ValueError, OverflowError):
        return 0


def safe_float(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError, OverflowError):
        return 0.0


def remove_tree(path: Path) -> None:
    try:
        shutil.rmtree(path)
    except FileNotFoundError:
        return


def load_cases(selected: set[str] | None = None) -> list[dict[str, Any]]:
    cases = read_json_file(CASES_PATH)["cases"]
    if selected:
        cases = [
            case
            for case in cases
            if case["name"] in selected or str(case["id"]) in selected
        ]
    if not cases:
        raise SystemExit("No benchmark cases selected")
    return cases


def compact_system(binary: Path) -> str:
    parts = [
        "You are a deterministic report artifact generator using the authoritative agent-ui-render skill below.",
        (SKILL_DIR / "SKILL.md").read_text(),
        "\n# Bundled reference: ui-input.md\n",
        (SKILL_DIR / "references" / "ui-input.md").read_text(),
        "\n# Bundled reference: dataset.md\n",
        (SKILL_DIR / "references" / "dataset.md").read_text(),
        f"""
# Benchmark execution override
The precondition gate has already succeeded: {binary} is available. The user explicitly requests payload mode for this benchmark.
Return exactly one compact version-1 JSON payload and nothing else: no Markdown fence, commentary, command output, HTML, CSS, JavaScript, Vue, or React.
The benchmark harness will run strict validation and rendering after your response. Include every supplied metric and every supplied dataset row. Preserve all facts, units, caveats, and business meaning exactly.
""",
    ]
    return "\n".join(parts)


def case_prompt(case: dict[str, Any]) -> str:
    facts = {
        key: case[key]
        for key in ("title", "summary", "metrics", "datasets", "alerts", "narrative")
        if key in case
    }
    requirements = "\n".join(f"- {item}" for item in case["requirements"])
    return f"""Create the requested report from only the facts below. Do not omit rows, invent data, or recalculate supplied metrics.

Requirements:
{requirements}

Source facts (JSON):
{json.dumps(facts, ensure_ascii=False, indent=2)}
"""


def validate_run_limits(args: argparse.Namespace, job_count: int) -> float:
    for name in ("repetitions", "max_workers", "max_attempts"):
        if getattr(args, name) < 1:
            raise SystemExit(f"--{name.replace('_', '-')} must be a positive integer")
    for name in ("max_budget_usd", "max_total_budget_usd"):
        value = getattr(args, name)
        if not math.isfinite(value) or value <= 0:
            raise SystemExit(f"--{name.replace('_', '-')} must be a positive number")
    worst_case = job_count * args.max_attempts * args.max_budget_usd
    if worst_case > args.max_total_budget_usd + 1e-9:
        raise SystemExit(
            f"worst-case API spend ${worst_case:.2f} exceeds "
            f"--max-total-budget-usd ${args.max_total_budget_usd:.2f}; lower "
            "--max-budget-usd/--max-attempts or explicitly raise the total cap"
        )
    return worst_case


def strip_fence(value: str) -> tuple[str, bool]:
    stripped = value.strip()
    match = re.fullmatch(
        r"```(?:html|json)?\s*\n?(.*?)\n?```", stripped, re.DOTALL | re.IGNORECASE
    )
    if match:
        return match.group(1).strip(), False
    return stripped, True
