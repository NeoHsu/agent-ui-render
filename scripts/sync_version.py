#!/usr/bin/env python3
"""Check or update every release-coupled agent-ui-render version surface."""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

SEMVER = re.compile(
    r"^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)"
    r"(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$"
)
PACKAGE_VERSION = re.compile(r'(?m)^version = "([^"]+)"$')
CORE_DEPENDENCY_VERSION = re.compile(
    r'(?m)^(?P<prefix>agent-ui-render-core = \{[^}\n]*\bversion = ")'
    r'(?P<version>[^"]+)(?P<suffix>"[^}\n]*\})$'
)
DIST_PLAN_VERSION = re.compile(r"dist plan --tag v([^\s]+)")


def validate_version(value: str) -> str:
    if not SEMVER.fullmatch(value):
        raise ValueError(f"invalid semantic version: {value!r}")
    return value


def _replace_once(
    source: str, pattern: re.Pattern[str], replacement: str, label: str
) -> str:
    updated, count = pattern.subn(replacement, source, count=1)
    if count != 1:
        raise ValueError(f"expected exactly one {label}, found {count}")
    return updated


def _parse_json_object(source: str, label: str) -> dict[str, Any]:
    try:
        value = json.loads(source)
    except json.JSONDecodeError as exc:
        raise ValueError(
            f"invalid JSON in {label} at line {exc.lineno}, column {exc.colno}: {exc.msg}"
        ) from exc
    if not isinstance(value, dict):
        raise ValueError(f"expected a JSON object in {label}")
    return value


def _read_json_object(path: Path) -> dict[str, Any]:
    try:
        source = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise ValueError(f"cannot read {path}: {exc}") from exc
    return _parse_json_object(source, str(path))


def _package_version(path: Path) -> str:
    match = PACKAGE_VERSION.search(path.read_text())
    if match is None:
        raise ValueError(f"missing package version in {path}")
    return match.group(1)


def _core_dependency_version(path: Path) -> str:
    match = CORE_DEPENDENCY_VERSION.search(path.read_text())
    if match is None:
        raise ValueError(f"missing versioned agent-ui-render-core dependency in {path}")
    return match.group("version")


def collect_versions(root: Path) -> dict[str, str]:
    lock = root.joinpath("Cargo.lock").read_text()
    manifest = _read_json_object(
        root / "skills/agent-ui-render/compatibility.json"
    )
    release = root.joinpath("docs/release.md").read_text()
    release_match = DIST_PLAN_VERSION.search(release)
    if release_match is None:
        raise ValueError("docs/release.md has no dist plan tag")

    versions = {
        "cli Cargo.toml": _package_version(
            root / "crates/agent-ui-render-cli/Cargo.toml"
        ),
        "core Cargo.toml": _package_version(
            root / "crates/agent-ui-render-core/Cargo.toml"
        ),
        "CLI core dependency": _core_dependency_version(
            root / "crates/agent-ui-render-cli/Cargo.toml"
        ),
        "CLI Cargo.lock": _lock_package_version(lock, "agent-ui-render"),
        "core Cargo.lock": _lock_package_version(lock, "agent-ui-render-core"),
        "Skill manifest": str(manifest["skillVersion"]),
        "Skill recommended CLI": str(manifest["cli"]["recommendedVersion"]),
        "release plan tag": release_match.group(1),
    }
    for version in versions.values():
        validate_version(version)
    return versions


def _lock_package_version(source: str, package: str) -> str:
    pattern = re.compile(
        rf'(?ms)^\[\[package\]\]\nname = "{re.escape(package)}"\nversion = "([^"]+)"'
    )
    matches = pattern.findall(source)
    if len(matches) != 1:
        raise ValueError(
            f"expected one Cargo.lock package {package!r}, found {len(matches)}"
        )
    return matches[0]


def check_versions(root: Path) -> str:
    versions = collect_versions(root)
    distinct = set(versions.values())
    if len(distinct) != 1:
        detail = "\n".join(f"  {name}: {version}" for name, version in versions.items())
        raise ValueError(f"release version surfaces disagree:\n{detail}")
    return distinct.pop()


def update_versions(root: Path, version: str, *, dry_run: bool = False) -> list[Path]:
    version = validate_version(version)
    replacements: dict[Path, str] = {}

    for relative in [
        "crates/agent-ui-render-cli/Cargo.toml",
        "crates/agent-ui-render-core/Cargo.toml",
    ]:
        path = root / relative
        replacements[path] = _replace_once(
            path.read_text(),
            PACKAGE_VERSION,
            f'version = "{version}"',
            f"package version in {relative}",
        )

    cli_manifest = root / "crates/agent-ui-render-cli/Cargo.toml"
    replacements[cli_manifest] = _replace_once(
        replacements[cli_manifest],
        CORE_DEPENDENCY_VERSION,
        rf'\g<prefix>{version}\g<suffix>',
        "agent-ui-render-core dependency version",
    )

    lock_path = root / "Cargo.lock"
    lock = lock_path.read_text()
    for package in ["agent-ui-render", "agent-ui-render-core"]:
        pattern = re.compile(
            rf'(?m)(^name = "{re.escape(package)}"\nversion = ")[^"]+("$)'
        )
        lock = _replace_once(
            lock,
            pattern,
            rf"\g<1>{version}\g<2>",
            f"Cargo.lock package {package}",
        )
    replacements[lock_path] = lock

    manifest_path = root / "skills/agent-ui-render/compatibility.json"
    manifest_source = manifest_path.read_text()
    manifest_source = _replace_once(
        manifest_source,
        re.compile(r'("skillVersion"\s*:\s*")[^"]+("\s*,)'),
        rf"\g<1>{version}\g<2>",
        "Skill manifest skillVersion",
    )
    manifest_source = _replace_once(
        manifest_source,
        re.compile(r'("recommendedVersion"\s*:\s*")[^"]+("\s*)'),
        rf"\g<1>{version}\g<2>",
        "Skill manifest recommendedVersion",
    )
    _parse_json_object(manifest_source, "updated Skill manifest")
    replacements[manifest_path] = manifest_source

    release_path = root / "docs/release.md"
    replacements[release_path] = _replace_once(
        release_path.read_text(),
        DIST_PLAN_VERSION,
        f"dist plan --tag v{version}",
        "release dist plan tag",
    )

    changed = [
        path for path, content in replacements.items() if path.read_text() != content
    ]
    if not dry_run:
        for path in changed:
            _atomic_write(path, replacements[path])
        checked = check_versions(root)
        if checked != version:
            raise ValueError(
                f"post-update version check returned {checked}, expected {version}"
            )
    return changed


def _atomic_write(path: Path, content: str) -> None:
    mode = path.stat().st_mode
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=path.parent, delete=False
    ) as output:
        output.write(content)
        temporary = Path(output.name)
    os.chmod(temporary, mode)
    os.replace(temporary, path)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version", nargs="?", help="semantic version to write")
    parser.add_argument(
        "--check", action="store_true", help="check surfaces without modifying files"
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="show files that would change"
    )
    arguments = parser.parse_args()
    if arguments.check and arguments.version:
        parser.error("--check cannot be combined with a version")
    if arguments.dry_run and not arguments.version:
        parser.error("--dry-run requires a version")

    root = Path(__file__).resolve().parent.parent
    try:
        if arguments.version:
            changed = update_versions(
                root, arguments.version, dry_run=arguments.dry_run
            )
            action = "Would update" if arguments.dry_run else "Updated"
            if changed:
                print(f"{action} {len(changed)} version surface file(s):")
                for path in changed:
                    print(f"  {path.relative_to(root)}")
            else:
                print(f"OK: all version surfaces already use {arguments.version}")
        else:
            version = check_versions(root)
            print(f"OK: all release version surfaces agree on {version}")
    except (KeyError, OSError, ValueError, json.JSONDecodeError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
