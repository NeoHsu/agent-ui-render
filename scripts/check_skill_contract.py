#!/usr/bin/env python3
"""Fail when agent-ui-render Skill contract summaries drift from JSON Schemas."""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SKILL_DIR = ROOT / "skills" / "agent-ui-render"
V1_REFERENCE = SKILL_DIR / "references" / "ui-input.md"
V2_CHART_REFERENCE = SKILL_DIR / "references" / "charts-v2.md"
V3_REFERENCE = SKILL_DIR / "references" / "ui-input-v3.md"
V1_SCHEMA = ROOT / "schemas" / "v1" / "compact.schema.json"
V2_SCHEMA = ROOT / "schemas" / "v2" / "compact.schema.json"
V3_SCHEMA = ROOT / "schemas" / "v3" / "compact.schema.json"


def braced_body(source: str, marker: str) -> str:
    marker_index = source.find(marker)
    if marker_index < 0:
        raise ValueError(f"missing contract marker {marker!r}")
    start = source.find("{", marker_index)
    if start < 0:
        raise ValueError(f"missing opening brace after {marker!r}")

    depth = 0
    for index in range(start, len(source)):
        character = source[index]
        if character == "{":
            depth += 1
        elif character == "}":
            depth -= 1
            if depth == 0:
                return source[start + 1 : index]
    raise ValueError(f"missing closing brace after {marker!r}")


def top_level_property_keys(body: str) -> set[str]:
    keys: set[str] = set()
    depth = 0
    for line in body.splitlines():
        if depth == 0:
            match = re.match(r"\s*([A-Za-z][A-Za-z0-9]*)(?:\?)?:", line)
            if match:
                keys.add(match.group(1))
        depth += line.count("{") - line.count("}")
    return keys


def tuple_codes(source: str, type_name: str, *, dataset_marker: str | None) -> set[str]:
    body = type_union_body(source, type_name)
    codes: set[str] = set()
    for line in body.splitlines():
        stripped = line.strip()
        if not stripped.startswith("| ["):
            continue
        prefix = stripped
        if dataset_marker and dataset_marker in prefix:
            prefix = prefix.split(dataset_marker, 1)[0]
        matches = re.findall(r'"([a-z0-9]+)"', prefix)
        if matches:
            codes.update(matches if dataset_marker else matches[:1])
    return codes


def type_union_body(source: str, type_name: str) -> str:
    marker = f"type {type_name} ="
    start = source.find(marker)
    if start < 0:
        raise ValueError(f"missing contract marker {marker!r}")
    start += len(marker)
    end = source.find(";", start)
    if end < 0:
        raise ValueError(f"missing semicolon after {marker!r}")
    return source[start:end]


def option_keys(source: str) -> set[str]:
    start = source.find("## Options")
    end = source.find("## Layout tuples", start)
    if start < 0 or end < 0:
        raise ValueError("missing v2 options table")
    keys: set[str] = set()
    for line in source[start:end].splitlines():
        if not line.startswith("|"):
            continue
        first_cell = line.split("|", 2)[1]
        keys.update(re.findall(r"`([a-z]+)`", first_cell))
    return keys


def documented_span_values(source: str) -> set[str]:
    match = re.search(r"^- `span`:\s*(.+)$", source, re.MULTILINE)
    if match is None:
        raise ValueError("missing v3 span value summary")
    return set(re.findall(r"`([^`]+)`", match.group(1)))


def schema_layout_codes(schema: dict[str, Any]) -> set[str]:
    definitions = schema["$defs"]
    codes: set[str] = set()
    for name in ("layerView", "facetView", "concatView", "repeatView"):
        first = definitions[name]["prefixItems"][0]
        codes.add(str(first["const"]))
    return codes


def compare(
    label: str, documented: set[str], expected: set[str], errors: list[str]
) -> None:
    if documented == expected:
        return
    missing = sorted(expected - documented)
    extra = sorted(documented - expected)
    details = []
    if missing:
        details.append(f"missing {missing}")
    if extra:
        details.append(f"extra {extra}")
    errors.append(f"{label}: {', '.join(details)}")


def load_json(path: Path) -> dict[str, Any]:
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError(f"cannot load JSON object from {path}: {error}") from error
    if not isinstance(value, dict):
        raise ValueError(f"{path} must contain a JSON object")
    return value


def main() -> int:
    try:
        v1_reference = V1_REFERENCE.read_text(encoding="utf-8")
        chart_reference = V2_CHART_REFERENCE.read_text(encoding="utf-8")
        v3_reference = V3_REFERENCE.read_text(encoding="utf-8")
        v1_schema = load_json(V1_SCHEMA)
        v2_schema = load_json(V2_SCHEMA)
        v3_schema = load_json(V3_SCHEMA)

        errors: list[str] = []
        compare(
            "v1 top-level keys",
            top_level_property_keys(braced_body(v1_reference, "type CompactReport =")),
            set(v1_schema["properties"]),
            errors,
        )
        compare(
            "v3 top-level keys",
            top_level_property_keys(braced_body(v3_reference, "type CompactV3 =")),
            set(v3_schema["properties"]),
            errors,
        )
        panel_schema = v3_schema["$defs"]["panelContent"]
        compare(
            "v3 panel content keys",
            top_level_property_keys(braced_body(v3_reference, "content: {")),
            set(panel_schema["properties"]),
            errors,
        )
        compare(
            "v2 chart codes",
            tuple_codes(chart_reference, "ChartView", dataset_marker=", D"),
            set(v2_schema["$defs"]["chartCode"]["enum"]),
            errors,
        )
        compare(
            "v2 layout codes",
            tuple_codes(chart_reference, "LayoutView", dataset_marker=None),
            schema_layout_codes(v2_schema),
            errors,
        )
        compare(
            "v2 option keys",
            option_keys(chart_reference),
            set(v2_schema["$defs"]["options"]["properties"]),
            errors,
        )
        compare(
            "v3 span values",
            documented_span_values(v3_reference),
            set(
                v3_schema["$defs"]["presentationOptions"]["properties"]["span"]["enum"]
            ),
            errors,
        )
    except (LookupError, OSError, TypeError, ValueError) as error:
        print(f"ERROR: Skill contract check failed: {error}", file=sys.stderr)
        return 1

    if errors:
        for error in errors:
            print(f"ERROR: Skill contract drift: {error}", file=sys.stderr)
        return 1

    print("OK: Skill contract keys and v2/v3 enums match bundled compact schemas.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
