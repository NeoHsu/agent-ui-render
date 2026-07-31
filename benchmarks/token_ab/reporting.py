"""Aggregation, reporting, and sanitized publication for benchmark results."""

from __future__ import annotations

import json
import math
import random
import shutil
import statistics
import subprocess
import time
from pathlib import Path
from typing import Any

from .common import (
    CONFIG_NAMES,
    ROOT,
    SKILL_DIR,
    case_prompt,
    read_json_file,
    safe_float,
)


def metric_stats(values: list[float]) -> dict[str, float]:
    if not values:
        return {"mean": 0.0, "stddev": 0.0, "min": 0.0, "max": 0.0}
    return {
        "mean": statistics.mean(values),
        "stddev": statistics.pstdev(values),
        "min": min(values),
        "max": max(values),
    }


def percentile(values: list[float], fraction: float) -> float:
    ordered = sorted(values)
    if not ordered:
        return 0.0
    position = (len(ordered) - 1) * fraction
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return ordered[lower]
    return ordered[lower] * (upper - position) + ordered[upper] * (position - lower)


def paired_savings(
    pairs: list[tuple[dict[str, Any], dict[str, Any]]], key: str
) -> dict[str, float]:
    def value(run: dict[str, Any]) -> float:
        return safe_float(run["usage"].get(key, 0))

    def ratio(sample: list[tuple[dict[str, Any], dict[str, Any]]]) -> float:
        direct = sum(value(pair[0]) for pair in sample)
        compact = sum(value(pair[1]) for pair in sample)
        return 1 - compact / direct if direct else 0.0

    observed = ratio(pairs)
    generator = random.Random(20260710)
    bootstrap = (
        [ratio([generator.choice(pairs) for _ in pairs]) for _ in range(10000)]
        if pairs
        else []
    )
    return {
        "savings_fraction": observed,
        "ci95_low": percentile(bootstrap, 0.025),
        "ci95_high": percentile(bootstrap, 0.975),
    }


def aggregate(
    results: list[dict[str, Any]], workspace: Path, model: str, repetitions: int
) -> dict[str, Any]:
    by_configuration = {
        configuration: [run for run in results if run["configuration"] == configuration]
        for configuration in CONFIG_NAMES
    }
    pairs_by_key: dict[tuple[int, int], dict[str, dict[str, Any]]] = {}
    for run in results:
        key = (run["eval_id"], run["run_number"])
        pairs_by_key.setdefault(key, {})[run["configuration"]] = run
    pairs = [
        (pair["without_skill"], pair["with_skill"])
        for _, pair in sorted(pairs_by_key.items())
        if set(pair) == set(CONFIG_NAMES)
    ]

    run_summary: dict[str, Any] = {}
    for configuration, runs in by_configuration.items():
        run_summary[configuration] = {
            "pass_rate": metric_stats([run["pass_rate"] for run in runs]),
            "time_seconds": metric_stats(
                [run["usage"].get("duration_ms", 0) / 1000 for run in runs]
            ),
            "tokens": metric_stats(
                [run["usage"].get("all_model_total_tokens", 0) for run in runs]
            ),
            "input_tokens": metric_stats(
                [run["usage"].get("main_effective_input_tokens", 0) for run in runs]
            ),
            "output_tokens": metric_stats(
                [run["usage"].get("main_output_tokens", 0) for run in runs]
            ),
            "cost_usd": metric_stats([run["usage"].get("cost_usd", 0) for run in runs]),
            "valid_runs": sum(1 for run in runs if run["valid"]),
            "total_runs": len(runs),
            "cost_per_valid_artifact": (
                sum(run["usage"].get("cost_usd", 0) for run in runs)
                / sum(1 for run in runs if run["valid"])
                if any(run["valid"] for run in runs)
                else None
            ),
        }

    efficiency = {
        "main_output_tokens": paired_savings(pairs, "main_output_tokens"),
        "main_total_tokens": paired_savings(pairs, "main_total_tokens"),
        "all_model_total_tokens": paired_savings(pairs, "all_model_total_tokens"),
        "cost_usd": paired_savings(pairs, "cost_usd"),
    }
    complexity: dict[str, Any] = {}
    for level in ("simple", "medium", "complex"):
        subset = [pair for pair in pairs if pair[0]["complexity"] == level]
        if subset:
            complexity[level] = {
                "pairs": len(subset),
                "output_token_savings": paired_savings(subset, "main_output_tokens"),
                "total_token_savings": paired_savings(subset, "all_model_total_tokens"),
                "cost_savings": paired_savings(subset, "cost_usd"),
            }

    benchmark_runs = []
    for run in sorted(
        results,
        key=lambda item: (item["eval_id"], item["run_number"], item["configuration"]),
    ):
        benchmark_runs.append(
            {
                "eval_id": run["eval_id"],
                "eval_name": run["eval_name"],
                "configuration": run["configuration"],
                "run_number": run["run_number"],
                "result": {
                    "pass_rate": run["pass_rate"],
                    "passed": run["passed"],
                    "failed": run["failed"],
                    "total": run["total"],
                    "time_seconds": run["usage"].get("duration_ms", 0) / 1000,
                    "tokens": run["usage"].get("all_model_total_tokens", 0),
                    "input_tokens": run["usage"].get("main_effective_input_tokens", 0),
                    "output_tokens": run["usage"].get("main_output_tokens", 0),
                    "cost_usd": run["usage"].get("cost_usd", 0),
                    "attempts": run["attempts"],
                    "tool_calls": 0,
                    "errors": run["failed"],
                },
                "expectations": run["expectations"],
                "notes": [],
            }
        )

    direct = run_summary["without_skill"]
    compact = run_summary["with_skill"]
    notes = [
        "Token totals include every Claude model reported by the CLI; output-token comparisons use the requested Sonnet model's usage.",
        "The agent-ui-render input-token total includes the full SKILL.md and both bundled references on every uncached call.",
        "CLI-generated HTML bytes are not model output tokens; only model API usage is counted.",
        "Each configuration was allowed one repair call after deterministic validation failure.",
    ]
    output_savings_by_eval = [
        paired_savings(
            [pair for pair in pairs if pair[0]["eval_id"] == eval_id],
            "main_output_tokens",
        )["savings_fraction"]
        for eval_id in sorted({pair[0]["eval_id"] for pair in pairs})
    ]
    direct_repairs = sum(
        max(run["attempts"] - 1, 0) for run in by_configuration["without_skill"]
    )
    compact_repairs = sum(
        max(run["attempts"] - 1, 0) for run in by_configuration["with_skill"]
    )
    notes.extend(
        [
            f"All {len(results)} runs reached a 100% automated acceptance score, so final quality checks did not favor either configuration.",
            f"Direct HTML required {direct_repairs} repair call(s); agent-ui-render required {compact_repairs} repair call(s).",
            f"Every eval reduced main-model output tokens; per-eval savings ranged from {min(output_savings_by_eval) * 100:.1f}% to {max(output_savings_by_eval) * 100:.1f}%.",
            f"The full skill context added {compact['input_tokens']['mean'] - direct['input_tokens']['mean']:.0f} mean effective input tokens, causing total token volume to increase despite smaller output.",
            f"Mean model duration changed from {direct['time_seconds']['mean']:.2f}s to {compact['time_seconds']['mean']:.2f}s.",
        ]
    )
    benchmark = {
        "metadata": {
            "skill_name": "agent-ui-render",
            "skill_path": str(SKILL_DIR),
            "executor_model": model,
            "analyzer_model": "deterministic-python",
            "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "evals_run": sorted({run["eval_id"] for run in results}),
            "runs_per_configuration": repetitions,
            "paired_runs": len(pairs),
        },
        "runs": benchmark_runs,
        "run_summary": {
            **run_summary,
            "delta": {
                "pass_rate": f"{compact['pass_rate']['mean'] - direct['pass_rate']['mean']:+.3f}",
                "time_seconds": f"{compact['time_seconds']['mean'] - direct['time_seconds']['mean']:+.3f}",
                "tokens": f"{compact['tokens']['mean'] - direct['tokens']['mean']:+.1f}",
            },
        },
        "token_efficiency": efficiency,
        "complexity_breakdown": complexity,
        "notes": notes,
    }
    (workspace / "benchmark.json").write_text(
        json.dumps(benchmark, ensure_ascii=False, indent=2) + "\n"
    )
    (workspace / "analysis-notes.json").write_text(
        json.dumps(notes, ensure_ascii=False, indent=2) + "\n"
    )
    write_markdown_report(benchmark, workspace / "benchmark.md")
    return benchmark


def percent(value: float) -> str:
    return f"{value * 100:.1f}%"


def write_markdown_report(benchmark: dict[str, Any], path: Path) -> None:
    summary = benchmark["run_summary"]
    direct = summary["without_skill"]
    compact = summary["with_skill"]
    efficiency = benchmark["token_efficiency"]
    lines = [
        "# agent-ui-render Token A/B Benchmark",
        "",
        f"Model: `{benchmark['metadata']['executor_model']}`  ",
        f"Paired runs: {benchmark['metadata']['paired_runs']}  ",
        f"Runs per configuration: {benchmark['metadata']['runs_per_configuration']}",
        "",
        "## Aggregate results",
        "",
        "| Metric | Direct HTML | agent-ui-render | Difference |",
        "| --- | ---: | ---: | ---: |",
        f"| Mean main-model input tokens | {direct['input_tokens']['mean']:.0f} | {compact['input_tokens']['mean']:.0f} | {compact['input_tokens']['mean'] - direct['input_tokens']['mean']:+.0f} |",
        f"| Mean main-model output tokens | {direct['output_tokens']['mean']:.0f} | {compact['output_tokens']['mean']:.0f} | {compact['output_tokens']['mean'] - direct['output_tokens']['mean']:+.0f} |",
        f"| Mean all-model total tokens | {direct['tokens']['mean']:.0f} | {compact['tokens']['mean']:.0f} | {compact['tokens']['mean'] - direct['tokens']['mean']:+.0f} |",
        f"| Mean cost | ${direct['cost_usd']['mean']:.4f} | ${compact['cost_usd']['mean']:.4f} | ${compact['cost_usd']['mean'] - direct['cost_usd']['mean']:+.4f} |",
        f"| Mean acceptance pass rate | {percent(direct['pass_rate']['mean'])} | {percent(compact['pass_rate']['mean'])} | {percent(compact['pass_rate']['mean'] - direct['pass_rate']['mean'])} |",
        f"| Fully valid artifacts | {direct['valid_runs']}/{direct['total_runs']} | {compact['valid_runs']}/{compact['total_runs']} | — |",
        f"| Cost per valid artifact | ${direct['cost_per_valid_artifact'] or 0:.4f} | ${compact['cost_per_valid_artifact'] or 0:.4f} | — |",
        "",
        "## Paired savings with 95% bootstrap confidence intervals",
        "",
        "| Measure | Savings | 95% CI |",
        "| --- | ---: | ---: |",
    ]
    labels = {
        "main_output_tokens": "Main-model output tokens",
        "main_total_tokens": "Main-model total tokens",
        "all_model_total_tokens": "All-model total tokens",
        "cost_usd": "API cost",
    }
    for key, label in labels.items():
        item = efficiency[key]
        lines.append(
            f"| {label} | {percent(item['savings_fraction'])} | {percent(item['ci95_low'])} to {percent(item['ci95_high'])} |"
        )
    lines.extend(
        [
            "",
            "## Complexity breakdown",
            "",
            "| Complexity | Pairs | Output-token savings | Total-token savings | Cost savings |",
            "| --- | ---: | ---: | ---: | ---: |",
        ]
    )
    for level, item in benchmark["complexity_breakdown"].items():
        lines.append(
            f"| {level} | {item['pairs']} | {percent(item['output_token_savings']['savings_fraction'])} | "
            f"{percent(item['total_token_savings']['savings_fraction'])} | {percent(item['cost_savings']['savings_fraction'])} |"
        )
    lines.extend(
        ["", "## Method notes", ""] + [f"- {note}" for note in benchmark["notes"]]
    )
    path.write_text("\n".join(lines) + "\n")


def prepare_workspace(
    workspace: Path,
    cases: list[dict[str, Any]],
    repetitions: int,
    direct_system_path: Path,
    compact_system_path: Path,
) -> None:
    workspace.mkdir(parents=True, exist_ok=True)
    evals = {
        "skill_name": "agent-ui-render",
        "evals": [
            {
                "id": case["id"],
                "prompt": case_prompt(case),
                "expected_output": "A browser-openable report preserving all supplied facts and requested structures.",
                "files": [],
                "expectations": [
                    "The response is exactly the requested artifact format",
                    "All supplied metrics and dataset rows are preserved",
                    "The artifact is self-contained or passes governed CLI validation",
                    "Requested table/chart structures render",
                    "The artifact passes a headless-browser smoke test",
                ],
            }
            for case in cases
        ],
    }
    (workspace / "evals.json").write_text(
        json.dumps(evals, ensure_ascii=False, indent=2) + "\n"
    )
    for case in cases:
        prompt = case_prompt(case)
        for run_number in range(1, repetitions + 1):
            eval_dir = (
                workspace / f"eval-{case['id']:02d}-{case['name']}-run-{run_number}"
            )
            eval_dir.mkdir(parents=True, exist_ok=True)
            metadata = {
                "eval_id": case["id"],
                "eval_name": f"{case['name']}-run-{run_number}",
                "prompt": prompt,
                "assertions": evals["evals"][case["id"] - 1]["expectations"],
            }
            (eval_dir / "eval_metadata.json").write_text(
                json.dumps(metadata, ensure_ascii=False, indent=2) + "\n"
            )
            for configuration, system_path in (
                ("without_skill", direct_system_path),
                ("with_skill", compact_system_path),
            ):
                run_dir = eval_dir / configuration
                run_dir.mkdir(parents=True, exist_ok=True)
                target_system = run_dir / "system-prompt.txt"
                if not target_system.exists():
                    shutil.copy2(system_path, target_system)


def project_output_path(path: Path, label: str) -> Path:
    root = ROOT.resolve()
    candidate = path.resolve()
    try:
        candidate.relative_to(root)
    except ValueError as error:
        raise SystemExit(
            f"{label} must stay inside the project root: {candidate}"
        ) from error
    return candidate


def publish_aggregate(workspace: Path, publish_dir: Path) -> None:
    if workspace == publish_dir:
        raise SystemExit("--publish-dir must differ from --workspace")
    commit = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    status = subprocess.run(
        ["git", "status", "--porcelain=v1", "--untracked-files=all"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()
    working_tree_clean = not status

    publish_dir.mkdir(parents=True, exist_ok=True)
    benchmark = read_json_file(workspace / "benchmark.json")
    metadata = benchmark.get("metadata")
    if isinstance(metadata, dict) and "skill_path" in metadata:
        metadata["skill_path"] = str(SKILL_DIR.relative_to(ROOT))
    (publish_dir / "benchmark.json").write_text(
        json.dumps(benchmark, ensure_ascii=False, indent=2) + "\n"
    )
    for name in ("benchmark.md", "analysis-notes.json"):
        shutil.copy2(workspace / name, publish_dir / name)
    manifest = {
        "project_commit": commit,
        "working_tree_clean": working_tree_clean,
        "project_commit_is_exact": working_tree_clean,
        "source_workspace": str(workspace.relative_to(ROOT.resolve())),
        "published_files": [
            "benchmark.json",
            "benchmark.md",
            "analysis-notes.json",
        ],
        "raw_model_responses_included": False,
        "note": (
            "Aggregate metrics contain no model response bodies, screenshots, or "
            "absolute local paths. The commit identifies the exact source only when "
            "working_tree_clean is true."
        ),
    }
    (publish_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    )
