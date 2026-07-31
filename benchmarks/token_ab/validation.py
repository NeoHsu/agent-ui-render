"""Artifact extraction and deterministic acceptance checks for benchmark runs."""

from __future__ import annotations

import contextlib
import json
import re
import subprocess
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from .common import (
    normalize_space,
    remove_tree,
    safe_float,
    safe_int,
    strip_fence,
)


class TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self.scripts: list[tuple[str, str]] = []
        self._script_type = ""
        self._script_parts: list[str] | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "script":
            values = {key.lower(): value or "" for key, value in attrs}
            self._script_type = values.get("type", "")
            self._script_parts = []

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._script_parts is not None:
            self.scripts.append((self._script_type, "".join(self._script_parts)))
            self._script_parts = None
            self._script_type = ""

    def handle_data(self, data: str) -> None:
        if self._script_parts is not None:
            self._script_parts.append(data)
        else:
            self.parts.append(data)

    @property
    def text(self) -> str:
        return normalize_space(" ".join(self.parts))


def extract_html(value: str) -> tuple[str, bool]:
    stripped, pure = strip_fence(value)
    lower = stripped.lower()
    starts = [
        position
        for marker in ("<!doctype", "<html")
        if (position := lower.find(marker)) >= 0
    ]
    if not starts:
        return stripped, False
    start = min(starts)
    end = lower.rfind("</html>")
    if end < start:
        return stripped[start:], False
    end += len("</html>")
    artifact = stripped[start:end]
    return artifact, pure and start == 0 and not stripped[end:].strip()


def extract_json(value: str) -> tuple[str, Any | None, bool, str | None]:
    stripped, pure = strip_fence(value)
    start = stripped.find("{")
    if start < 0:
        return stripped, None, False, "response contains no JSON object"
    decoder = json.JSONDecoder()
    try:
        payload, consumed = decoder.raw_decode(stripped[start:])
    except json.JSONDecodeError as error:
        return stripped, None, False, f"JSON parse error: {error}"
    artifact = stripped[start : start + consumed]
    trailing = stripped[start + consumed :].strip()
    return artifact, payload, pure and start == 0 and not trailing, None


def flatten_values(value: Any) -> list[Any]:
    if isinstance(value, dict):
        return [item for child in value.values() for item in flatten_values(child)]
    if isinstance(value, list):
        return [item for child in value for item in flatten_values(child)]
    return [value]


def expected_values(case: dict[str, Any]) -> list[Any]:
    values: list[Any] = [case["title"], case["summary"]]
    for metric in case.get("metrics", []):
        values.extend((metric["label"], metric["value"]))
    for dataset in case.get("datasets", []):
        values.extend(flatten_values(dataset["rows"]))
    for alert in case.get("alerts", []):
        values.extend((alert["title"], alert["content"]))
    if narrative := case.get("narrative"):
        values.append(narrative)
    return [value for value in values if value is not None]


def number_candidates(value: float) -> list[str]:
    if isinstance(value, bool):
        return [str(value).lower()]
    number = safe_float(value)
    candidates = {str(value)}
    if isinstance(value, int) or number.is_integer():
        integer = safe_int(value)
        candidates.update({str(integer), f"{integer:,}"})
    else:
        candidates.add(f"{value:g}")
    if -1 <= number <= 1:
        percentage = number * 100
        candidates.update(
            {f"{percentage:g}%", f"{percentage:.1f}%", f"{percentage:.2f}%"}
        )
    return sorted(candidates)


def check_source_facts_in_html(
    case: dict[str, Any], artifact: str
) -> tuple[bool, list[str]]:
    parser = TextExtractor()
    with contextlib.suppress(Exception):
        parser.feed(artifact)
    haystacks = [normalize_space(artifact).casefold(), parser.text.casefold()]
    comma_free = [haystack.replace(",", "") for haystack in haystacks]
    missing: list[str] = []
    for value in expected_values(case):
        if isinstance(value, bool):
            candidates = [str(value).lower()]
        elif isinstance(value, (int, float)):
            candidates = number_candidates(value)
        else:
            candidates = [normalize_space(str(value))]
        found = False
        for candidate in candidates:
            normalized = candidate.casefold()
            if any(normalized in haystack for haystack in haystacks):
                found = True
                break
            if any(normalized.replace(",", "") in haystack for haystack in comma_free):
                found = True
                break
        if not found:
            missing.append(str(value))
    return not missing, missing[:20]


def check_source_facts_in_payload(
    case: dict[str, Any], payload: Any
) -> tuple[bool, list[str]]:
    actual = flatten_values(payload)
    actual_strings = {
        normalize_space(str(value)).casefold()
        for value in actual
        if isinstance(value, str)
    }
    actual_numbers = {
        safe_float(value)
        for value in actual
        if isinstance(value, (int, float)) and not isinstance(value, bool)
    }
    actual_bools = {value for value in actual if isinstance(value, bool)}
    missing: list[str] = []
    for value in expected_values(case):
        if isinstance(value, bool):
            found = value in actual_bools
        elif isinstance(value, (int, float)):
            found = safe_float(value) in actual_numbers
        else:
            found = normalize_space(str(value)).casefold() in actual_strings
        if not found:
            missing.append(str(value))
    return not missing, missing[:20]


def check_inline_scripts(artifact: str, workdir: Path) -> tuple[bool, str]:
    parser = TextExtractor()
    try:
        parser.feed(artifact)
    except Exception as error:
        return False, f"HTML parser error: {error}"
    javascript = [
        source
        for script_type, source in parser.scripts
        if script_type.casefold() not in {"application/json", "application/ld+json"}
        and source.strip()
    ]
    for index, source in enumerate(javascript, start=1):
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            prefix=f"inline-script-{index}-",
            suffix=".js",
            dir=workdir,
            delete=False,
        ) as fixture:
            fixture.write(source)
            script_path = Path(fixture.name)
        result = subprocess.run(
            ["node", "--check", str(script_path)],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        if result.returncode != 0:
            return False, normalize_space(result.stderr)[-500:]
    return True, f"{len(javascript)} inline script(s) passed node --check"


def browser_smoke(
    html_path: Path, output_dir: Path, case: dict[str, Any], chrome: Path
) -> dict[str, Any]:
    screenshot = output_dir / "screenshot.png"
    dom_path = output_dir / "rendered-dom.html"
    stderr_path = output_dir / "chrome.stderr.txt"
    profile = output_dir / "chrome-profile"
    command = [
        str(chrome),
        "--headless=new",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--hide-scrollbars",
        "--no-first-run",
        "--no-default-browser-check",
        "--allow-file-access-from-files",
        f"--user-data-dir={profile}",
        "--window-size=1440,1200",
        "--virtual-time-budget=3000",
        f"--screenshot={screenshot}",
        "--dump-dom",
        html_path.resolve().as_uri(),
    ]
    timed_out = False
    try:
        result = subprocess.run(
            command, capture_output=True, text=True, timeout=10, check=False
        )
        dom = result.stdout
        chrome_stderr = result.stderr
        return_code: int | None = result.returncode
    except subprocess.TimeoutExpired as error:
        timed_out = True
        dom = error.stdout if error.stdout is not None else ""
        chrome_stderr = error.stderr if error.stderr is not None else ""
        return_code = None
        if isinstance(dom, bytes):
            dom = dom.decode(errors="replace")
        if isinstance(chrome_stderr, bytes):
            chrome_stderr = chrome_stderr.decode(errors="replace")
    except OSError as error:
        return {
            "passed": False,
            "evidence": f"Chrome failed: {error}",
            "structure": False,
        }
    dom_path.write_text(dom)
    stderr_path.write_text(chrome_stderr)
    normalized_dom = normalize_space(dom).casefold()
    missing_text = [
        text
        for text in case["required_text"]
        if normalize_space(text).casefold() not in normalized_dom
    ]
    features = case["features"]
    missing_structure: list[str] = []
    if features.get("table") and not re.search(r"<table\b", dom, re.IGNORECASE):
        missing_structure.append("table")
    if features.get("chart") and not re.search(
        r"<(?:svg|canvas)\b|chart", dom, re.IGNORECASE
    ):
        missing_structure.append("chart")
    screenshot_ok = screenshot.is_file() and screenshot.stat().st_size > 5000
    passed = (
        (return_code == 0 or timed_out)
        and len(dom) > 1000
        and screenshot_ok
        and not missing_text
    )
    structure_passed = passed and not missing_structure
    evidence = (
        f"Chrome exit={'timeout-after-render' if timed_out else return_code}, screenshot={screenshot.stat().st_size if screenshot.exists() else 0} bytes, "
        f"missing_text={missing_text}, missing_structure={missing_structure}"
    )
    remove_tree(profile)
    return {"passed": passed, "structure": structure_passed, "evidence": evidence}


def browser_acceptance_checks(browser: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "text": "The rendered report contains the requested table/chart structures",
            "passed": browser["structure"],
            "evidence": browser["evidence"],
        },
        {
            "text": "The artifact opens successfully in a headless browser and renders required text",
            "passed": browser["passed"],
            "evidence": browser["evidence"],
        },
    ]


def validate_direct(
    raw: str, case: dict[str, Any], attempt_dir: Path, chrome: Path
) -> dict[str, Any]:
    artifact, pure = extract_html(raw)
    html_path = attempt_dir / "report.html"
    html_path.write_text(artifact)
    lower = artifact.lower()
    parseable = "<html" in lower and "</html>" in lower and "<style" in lower
    external = re.findall(r"(?:src|href)\s*=\s*[\"']https?://", artifact, re.IGNORECASE)
    scripts_ok, scripts_evidence = check_inline_scripts(artifact, attempt_dir)
    facts_ok, missing_facts = check_source_facts_in_html(case, artifact)
    browser = (
        browser_smoke(html_path, attempt_dir, case, chrome)
        if parseable
        else {
            "passed": False,
            "structure": False,
            "evidence": "HTML structure check failed before browser launch",
        }
    )
    checks = [
        {
            "text": "The model returned one complete self-contained HTML document without wrapper commentary",
            "passed": parseable and pure,
            "evidence": f"parseable={parseable}, pure_artifact={pure}",
        },
        {
            "text": "All supplied metrics and dataset row values are preserved",
            "passed": facts_ok,
            "evidence": f"missing facts: {missing_facts}",
        },
        {
            "text": "The HTML has no external dependencies and inline JavaScript is syntactically valid",
            "passed": not external and scripts_ok,
            "evidence": f"external references={len(external)}; {scripts_evidence}",
        },
        *browser_acceptance_checks(browser),
    ]
    return {
        "artifact": html_path,
        "checks": checks,
        "errors": [check["evidence"] for check in checks if not check["passed"]],
    }


def validate_compact(
    raw: str,
    case: dict[str, Any],
    attempt_dir: Path,
    binary: Path,
    chrome: Path,
) -> dict[str, Any]:
    artifact, payload, pure, parse_error = extract_json(raw)
    input_path = attempt_dir / "report.input.json"
    input_path.write_text(artifact + "\n")
    validation_stdout = attempt_dir / "validate.stdout.json"
    validation_stderr = attempt_dir / "validate.stderr.txt"
    strict_ok = False
    validation_evidence = parse_error or "not executed"
    if payload is not None:
        validation = subprocess.run(
            [
                str(binary),
                "--warnings-as-errors",
                "-o",
                "json",
                "validate",
                str(input_path),
            ],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        validation_stdout.write_text(validation.stdout)
        validation_stderr.write_text(validation.stderr)
        strict_ok = validation.returncode == 0
        validation_evidence = f"exit={validation.returncode}; stdout={normalize_space(validation.stdout)}; stderr={normalize_space(validation.stderr)}"
    else:
        validation_stdout.write_text("")
        validation_stderr.write_text(parse_error or "parse failed")

    facts_ok, missing_facts = (
        check_source_facts_in_payload(case, payload)
        if payload is not None
        else (False, ["payload unavailable"])
    )
    html_path = attempt_dir / "report.html"
    render_ok = False
    render_evidence = "strict validation failed"
    if strict_ok:
        render = subprocess.run(
            [str(binary), "--quiet", "render", "html", str(input_path), str(html_path)],
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
        render_ok = (
            render.returncode == 0
            and html_path.is_file()
            and html_path.stat().st_size > 0
        )
        render_evidence = (
            f"exit={render.returncode}; stderr={normalize_space(render.stderr)}"
        )

    browser = (
        browser_smoke(html_path, attempt_dir, case, chrome)
        if render_ok
        else {
            "passed": False,
            "structure": False,
            "evidence": f"render unavailable: {render_evidence}",
        }
    )
    checks = [
        {
            "text": "The model returned one compact version-1 JSON payload without wrapper commentary",
            "passed": payload is not None and payload.get("version") == 1 and pure,
            "evidence": f"parse_error={parse_error}, version={payload.get('version') if isinstance(payload, dict) else None}, pure_artifact={pure}",
        },
        {
            "text": "All supplied metrics and dataset row values are preserved",
            "passed": facts_ok,
            "evidence": f"missing facts: {missing_facts}",
        },
        {
            "text": "The payload passes agent-ui-render strict validation and rendering without warnings",
            "passed": strict_ok and render_ok,
            "evidence": f"validation: {validation_evidence}; render: {render_evidence}",
        },
        *browser_acceptance_checks(browser),
    ]
    return {
        "artifact": input_path,
        "rendered_html": html_path if html_path.exists() else None,
        "checks": checks,
        "errors": [check["evidence"] for check in checks if not check["passed"]],
    }
