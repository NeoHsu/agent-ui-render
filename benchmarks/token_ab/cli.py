#!/usr/bin/env python3
"""Paired token/cost benchmark: direct LLM HTML vs agent-ui-render compact JSON."""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import random
import sys
from pathlib import Path
from typing import Any

from .common import (
    CONFIG_NAMES,
    DEFAULT_WORKSPACE,
    DIRECT_SYSTEM,
    PRINT_LOCK,
    ROOT,
    compact_system,
    load_cases,
    validate_run_limits,
)
from .common import (
    SKILL_DIR as SKILL_DIR,
)
from .execution import execute_run
from .reporting import (
    aggregate,
    prepare_workspace,
    project_output_path,
    publish_aggregate,
)


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workspace", type=Path, default=DEFAULT_WORKSPACE)
    parser.add_argument("--model", default="claude-sonnet-5")
    parser.add_argument("--effort", default="medium", choices=("low", "medium", "high"))
    parser.add_argument("--repetitions", type=int, default=3)
    parser.add_argument("--max-workers", type=int, default=4)
    parser.add_argument("--max-attempts", type=int, default=2)
    parser.add_argument(
        "--max-budget-usd",
        type=float,
        default=1.0,
        help="Hard Claude CLI budget for each attempt (default: 1.0)",
    )
    parser.add_argument(
        "--max-total-budget-usd",
        type=float,
        default=10.0,
        help="Reject a run whose per-attempt caps could exceed this total (default: 10.0)",
    )
    parser.add_argument(
        "--publish-dir",
        type=Path,
        help="Copy sanitized aggregate results and revision cleanliness metadata",
    )
    parser.add_argument(
        "--case",
        action="append",
        dest="cases",
        help="Case name or id; repeat to select multiple",
    )
    parser.add_argument(
        "--binary", type=Path, default=ROOT / "target" / "release" / "agent-ui-render"
    )
    parser.add_argument(
        "--chrome",
        type=Path,
        default=Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    )
    return parser.parse_args()


def build_jobs(
    cases: list[dict[str, Any]],
    args: argparse.Namespace,
    workspace: Path,
    binary: Path,
    chrome: Path,
    direct_system_path: Path,
    compact_system_path: Path,
) -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    for case in cases:
        for run_number in range(1, args.repetitions + 1):
            eval_dir = (
                workspace / f"eval-{case['id']:02d}-{case['name']}-run-{run_number}"
            )
            for arm, system_path in (
                ("without_skill", direct_system_path),
                ("with_skill", compact_system_path),
            ):
                jobs.append(
                    {
                        "case": case,
                        "run_number": run_number,
                        "arm": arm,
                        "run_dir": eval_dir / arm,
                        "system_path": system_path,
                        "model": args.model,
                        "effort": args.effort,
                        "max_budget_usd": args.max_budget_usd,
                        "max_attempts": args.max_attempts,
                        "binary": binary,
                        "chrome": chrome,
                    }
                )
    random.Random(20260710).shuffle(jobs)
    return jobs


def execute_jobs(jobs: list[dict[str, Any]], max_workers: int) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as executor:
        futures = {executor.submit(execute_run, job): job for job in jobs}
        for future in concurrent.futures.as_completed(futures):
            job = futures[future]
            try:
                result = future.result()
            except Exception as error:
                with PRINT_LOCK:
                    sys.stderr.write(
                        f"FAILED {job['arm']} {job['case']['name']} run {job['run_number']}: {error}\n"
                    )
                    sys.stderr.flush()
                raise
            result["run_number"] = job["run_number"]
            run_result_path = job["run_dir"] / "run-result.json"
            run_result_path.write_text(
                json.dumps(result, ensure_ascii=False, indent=2) + "\n"
            )
            results.append(result)
    return results


def main() -> int:
    args = parse_args()
    binary = args.binary.resolve()
    chrome = args.chrome.resolve()
    if not binary.is_file():
        raise SystemExit(f"agent-ui-render binary not found: {binary}")
    if not chrome.is_file():
        raise SystemExit(f"Google Chrome not found: {chrome}")
    cases = load_cases(set(args.cases) if args.cases else None)
    job_count = len(cases) * args.repetitions * len(CONFIG_NAMES)
    worst_case_budget = validate_run_limits(args, job_count)
    workspace = project_output_path(args.workspace, "--workspace")
    systems_dir = workspace / "systems"
    systems_dir.mkdir(parents=True, exist_ok=True)
    direct_system_path = systems_dir / "direct-html.txt"
    compact_system_path = systems_dir / "agent-ui-render.txt"
    direct_system_path.write_text(DIRECT_SYSTEM)
    compact_system_path.write_text(compact_system(binary))
    prepare_workspace(
        workspace, cases, args.repetitions, direct_system_path, compact_system_path
    )

    jobs = build_jobs(
        cases,
        args,
        workspace,
        binary,
        chrome,
        direct_system_path,
        compact_system_path,
    )
    sys.stdout.write(
        f"Running {len(jobs)} configurations in {workspace} with "
        f"max_workers={args.max_workers}; worst-case API cap ${worst_case_budget:.2f}\n"
    )
    sys.stdout.flush()
    results = execute_jobs(jobs, args.max_workers)

    benchmark = aggregate(results, workspace, args.model, args.repetitions)
    if args.publish_dir:
        publish_dir = project_output_path(args.publish_dir, "--publish-dir")
        publish_aggregate(workspace, publish_dir)
        sys.stdout.write(f"Published sanitized aggregate: {publish_dir}\n")
    sys.stdout.write(f"Benchmark complete: {workspace / 'benchmark.md'}\n")
    sys.stdout.write(json.dumps(benchmark["token_efficiency"], indent=2) + "\n")
    sys.stdout.flush()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
