"""Model invocation and per-run artifact persistence for the benchmark."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

from .common import (
    CONFIG_NAMES,
    PRINT_LOCK,
    case_prompt,
    read_json_file,
    safe_float,
    safe_int,
)
from .validation import (
    validate_compact,
    validate_direct,
)

_RETRY_DELAY = threading.Event()


def usage_from_response(response: dict[str, Any]) -> dict[str, Any]:
    usage = response.get("usage") or {}
    main_input = safe_int(usage.get("input_tokens", 0))
    main_cache_creation = safe_int(usage.get("cache_creation_input_tokens", 0))
    main_cache_read = safe_int(usage.get("cache_read_input_tokens", 0))
    main_output = safe_int(usage.get("output_tokens", 0))
    model_usage = response.get("modelUsage") or {}
    all_input = sum(
        safe_int(item.get("inputTokens", 0)) for item in model_usage.values()
    )
    all_cache_creation = sum(
        safe_int(item.get("cacheCreationInputTokens", 0))
        for item in model_usage.values()
    )
    all_cache_read = sum(
        safe_int(item.get("cacheReadInputTokens", 0)) for item in model_usage.values()
    )
    all_output = sum(
        safe_int(item.get("outputTokens", 0)) for item in model_usage.values()
    )
    return {
        "main_input_tokens": main_input,
        "main_cache_creation_input_tokens": main_cache_creation,
        "main_cache_read_input_tokens": main_cache_read,
        "main_output_tokens": main_output,
        "main_effective_input_tokens": main_input
        + main_cache_creation
        + main_cache_read,
        "main_total_tokens": main_input
        + main_cache_creation
        + main_cache_read
        + main_output,
        "all_model_input_tokens": all_input,
        "all_model_cache_creation_input_tokens": all_cache_creation,
        "all_model_cache_read_input_tokens": all_cache_read,
        "all_model_output_tokens": all_output,
        "all_model_effective_input_tokens": all_input
        + all_cache_creation
        + all_cache_read,
        "all_model_total_tokens": all_input
        + all_cache_creation
        + all_cache_read
        + all_output,
        "cost_usd": safe_float(response.get("total_cost_usd") or 0),
        "duration_ms": safe_int(response.get("duration_ms") or 0),
    }


def add_usage(total: dict[str, Any], current: dict[str, Any]) -> dict[str, Any]:
    if not total:
        return dict(current)
    return {key: total.get(key, 0) + value for key, value in current.items()}


def invoke_claude(
    prompt: str,
    system_path: Path,
    run_dir: Path,
    model: str,
    effort: str,
    max_budget_usd: float,
    attempt: int,
) -> tuple[dict[str, Any] | None, str | None]:
    command = [
        "claude",
        "-p",
        "--safe-mode",
        "--no-session-persistence",
        "--tools",
        "",
        "--model",
        model,
        "--effort",
        effort,
        "--max-budget-usd",
        str(max_budget_usd),
        "--output-format",
        "json",
        "--system-prompt-file",
        str(system_path),
    ]
    attempt_dir = run_dir / f"attempt-{attempt}"
    attempt_dir.mkdir(parents=True, exist_ok=True)
    (attempt_dir / "prompt.txt").write_text(prompt)
    last_error: str | None = None
    for transport_attempt in range(1, 4):
        started = time.monotonic()
        try:
            result = subprocess.run(
                command,
                input=prompt,
                capture_output=True,
                text=True,
                timeout=360,
                cwd=attempt_dir,
                check=False,
                env={**os.environ, "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC": "1"},
            )
        except subprocess.TimeoutExpired as error:
            last_error = f"Claude timeout: {error}"
            _RETRY_DELAY.wait(transport_attempt * 3)
            continue
        (attempt_dir / f"claude.stderr.{transport_attempt}.txt").write_text(
            result.stderr
        )
        (attempt_dir / f"claude.stdout.{transport_attempt}.txt").write_text(
            result.stdout
        )
        try:
            response = json.loads(result.stdout)
        except json.JSONDecodeError as error:
            last_error = f"Claude JSON envelope parse failed (exit {result.returncode}): {error}; {result.stderr[-500:]}"
            _RETRY_DELAY.wait(transport_attempt * 3)
            continue
        response["harness_wall_ms"] = round((time.monotonic() - started) * 1000)
        (attempt_dir / "claude-result.json").write_text(
            json.dumps(response, ensure_ascii=False, indent=2) + "\n"
        )
        if result.returncode == 0 and not response.get("is_error"):
            return response, None
        last_error = f"Claude invocation failed (exit {result.returncode}): {response.get('result') or response.get('api_error_status')}"
        _RETRY_DELAY.wait(transport_attempt * 3)
    return None, last_error


def repair_prompt(original: str, raw: str, errors: list[str], arm: str) -> str:
    artifact_name = (
        "compact JSON payload"
        if arm == "with_skill"
        else "self-contained HTML document"
    )
    return f"""The previous {artifact_name} failed automated acceptance checks. Return a complete corrected replacement only.

Original task:
{original}

Validation failures:
{json.dumps(errors, ensure_ascii=False, indent=2)}

Previous artifact:
{raw}
"""


def write_run_files(
    run_dir: Path,
    case: dict[str, Any],
    arm: str,
    prompt: str,
    final_raw: str,
    validation: dict[str, Any],
    usage: dict[str, Any],
    attempts: int,
    invocation_error: str | None,
) -> dict[str, Any]:
    outputs = run_dir / "outputs"
    outputs.mkdir(parents=True, exist_ok=True)
    final_attempt = run_dir / f"attempt-{attempts}"
    for name in (
        "report.html",
        "report.input.json",
        "screenshot.png",
        "rendered-dom.html",
        "validate.stdout.json",
        "validate.stderr.txt",
    ):
        source = final_attempt / name
        if source.exists():
            shutil.copy2(source, outputs / name)
    if arm == "with_skill" and (final_attempt / "report.html").exists():
        shutil.copy2(final_attempt / "report.html", outputs / "rendered-report.html")
    (outputs / "model-response.txt").write_text(final_raw)

    checks = validation["checks"]
    passed = sum(1 for check in checks if check["passed"])
    pass_rate = passed / len(checks) if checks else 0.0
    output_chars = sum(
        path.stat().st_size for path in outputs.rglob("*") if path.is_file()
    )
    metrics = {
        "tool_calls": {},
        "total_tool_calls": 0,
        "total_steps": attempts,
        "files_created": [
            str(path.relative_to(outputs))
            for path in outputs.rglob("*")
            if path.is_file()
        ],
        "errors_encountered": len(validation["errors"])
        + (1 if invocation_error else 0),
        "output_chars": output_chars,
        "transcript_chars": len(final_raw),
    }
    (outputs / "metrics.json").write_text(json.dumps(metrics, indent=2) + "\n")

    grading = {
        "expectations": checks,
        "summary": {
            "passed": passed,
            "failed": len(checks) - passed,
            "total": len(checks),
            "pass_rate": pass_rate,
        },
        "execution_metrics": metrics,
        "timing": {
            "executor_duration_seconds": round(usage.get("duration_ms", 0) / 1000, 3),
            "total_duration_seconds": round(usage.get("duration_ms", 0) / 1000, 3),
        },
        "claims": [],
        "user_notes_summary": {
            "uncertainties": [],
            "needs_review": [],
            "workarounds": [],
        },
        "eval_feedback": {
            "suggestions": [],
            "overall": "Deterministic checks cover structure, source facts, dependencies, strict validation, and browser rendering.",
        },
    }
    (run_dir / "grading.json").write_text(
        json.dumps(grading, ensure_ascii=False, indent=2) + "\n"
    )
    timing = {
        "total_tokens": usage.get("all_model_total_tokens", 0),
        "duration_ms": usage.get("duration_ms", 0),
        "total_duration_seconds": round(usage.get("duration_ms", 0) / 1000, 3),
    }
    (run_dir / "timing.json").write_text(json.dumps(timing, indent=2) + "\n")
    transcript = [
        f"# {case['title']} — {CONFIG_NAMES[arm]}",
        "",
        "## Prompt",
        prompt,
        "",
        "## Execution",
        f"- Attempts: {attempts}",
        f"- Automated pass rate: {pass_rate:.0%}",
        f"- Invocation error: {invocation_error or 'none'}",
        "",
        "## Model response",
        final_raw,
    ]
    (run_dir / "transcript.md").write_text("\n".join(transcript))

    result = {
        "status": "complete",
        "eval_id": case["id"],
        "eval_name": case["name"],
        "complexity": case["complexity"],
        "configuration": arm,
        "attempts": attempts,
        "pass_rate": pass_rate,
        "passed": passed,
        "failed": len(checks) - passed,
        "total": len(checks),
        "valid": pass_rate == 1.0,
        "usage": usage,
        "invocation_error": invocation_error,
        "expectations": checks,
    }
    (run_dir / "run-result.json").write_text(
        json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    )
    return result


def execute_run(job: dict[str, Any]) -> dict[str, Any]:
    case = job["case"]
    arm = job["arm"]
    run_dir: Path = job["run_dir"]
    cached = run_dir / "run-result.json"
    if cached.exists():
        return read_json_file(cached)

    prompt = case_prompt(case)
    current_prompt = prompt
    usage: dict[str, Any] = {}
    final_raw = ""
    validation: dict[str, Any] = {"checks": [], "errors": ["run did not start"]}
    invocation_error: str | None = None
    attempts = 0
    for attempts in range(1, job["max_attempts"] + 1):
        response, invocation_error = invoke_claude(
            current_prompt,
            job["system_path"],
            run_dir,
            job["model"],
            job["effort"],
            job["max_budget_usd"],
            attempts,
        )
        if response is None:
            break
        usage = add_usage(usage, usage_from_response(response))
        final_raw = str(response.get("result") or "")
        attempt_dir = run_dir / f"attempt-{attempts}"
        if arm == "with_skill":
            validation = validate_compact(
                final_raw, case, attempt_dir, job["binary"], job["chrome"]
            )
        else:
            validation = validate_direct(final_raw, case, attempt_dir, job["chrome"])
        (attempt_dir / "validation.json").write_text(
            json.dumps(validation["checks"], ensure_ascii=False, indent=2) + "\n"
        )
        if not validation["errors"]:
            break
        if attempts < job["max_attempts"]:
            current_prompt = repair_prompt(prompt, final_raw, validation["errors"], arm)

    if not validation["checks"]:
        validation = {
            "checks": [
                {
                    "text": "The model invocation completed",
                    "passed": False,
                    "evidence": invocation_error or "unknown failure",
                }
            ],
            "errors": [invocation_error or "unknown invocation failure"],
        }
    result = write_run_files(
        run_dir,
        case,
        arm,
        prompt,
        final_raw,
        validation,
        usage,
        attempts,
        invocation_error,
    )
    with PRINT_LOCK:
        sys.stdout.write(
            f"[{arm:13}] {case['name']:24} run {job['run_number']} "
            f"pass={result['pass_rate']:.0%} output={usage.get('main_output_tokens', 0)} "
            f"total={usage.get('all_model_total_tokens', 0)} cost=${usage.get('cost_usd', 0):.4f}\n"
        )
        sys.stdout.flush()
    return result
