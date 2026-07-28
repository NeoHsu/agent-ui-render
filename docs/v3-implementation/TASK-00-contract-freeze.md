# TASK-00: Freeze the compact v3 contract

## Metadata

- State: Ready for maintainer review
- `base_commit`:
  `482c3f864f92d9392081c660ddf45ea625d3a458`
- Depends on: None
- Expected commit:
  `docs(architecture): freeze compact v3 report contract`

## Goal

Turn the external architecture plan into an accepted repository decision and a
bounded execution package. Do not implement runtime behavior in this task.

## Required inputs

- `docs/adr/0001-compact-v3-tabbed-reports.md`
- `docs/v3-implementation/IMPLEMENTATION_RUNBOOK.md`
- Source Gist revision:
  `7d5b86d54138a3a32eb5b631219b1f9f5ec467d8`
- Source Gist SHA-256:
  `70b6c554c905598378e136457a9074f247702e4bc12cf1ab960f01cc5af51803`

## Allowed paths

- `docs/adr/0001-compact-v3-tabbed-reports.md`
- `docs/v3-implementation/**`

## Forbidden paths

- `crates/**`
- `renderer-vue/**`
- `generated/**`
- `schemas/**`
- `examples/**`
- `skills/**`
- `.github/**`
- `Cargo.toml`
- `Cargo.lock`
- GitHub repository settings

## Steps

1. Verify HEAD and the source Gist pins.
2. Review every ADR decision with the maintainer.
3. Resolve comments without expanding the governed payload surface.
4. Confirm the outermost-only rule for `info` and `span`.
5. Confirm theme and Vega rerender semantics.
6. Confirm fixed, dynamic, static, and print theme behavior.
7. Confirm the `themeTokens` conflict rule.
8. Confirm panel emptiness and duplicate-label comparison.
9. Confirm heading contexts and rich versus static print behavior.
10. Confirm fragment behavior and secondary-renderer opt-out.
11. Confirm exact performance and screenshot gates.
12. Change the ADR status from `Proposed` to `Accepted` only after explicit
    maintainer approval.
13. Ensure every later task has an allowlist, tests, definition of done, stop
    conditions, and one commit message.
14. Update `PROGRESS.md` with the review result.

## Verification

Run from the clean worktree:

```bash
git diff --check
python3 - <<'PY'
from pathlib import Path

paths = [
    Path("docs/adr/0001-compact-v3-tabbed-reports.md"),
    *Path("docs/v3-implementation").glob("*.md"),
]
for path in sorted(paths):
    for number, line in enumerate(path.read_text().splitlines(), 1):
        if len(line) > 80:
            raise SystemExit(f"{path}:{number}: line exceeds 80 characters")
print("v3 planning Markdown line lengths OK")
PY
```

Also run Markdown diagnostics on every changed file.

## Definition of done

- The ADR status is `Accepted` by the maintainer.
- The base commit and Gist revision are pinned.
- All contract ambiguities listed in the ADR have one decision.
- `TASK-01` through `TASK-05` contain no unresolved production choice.
- The runbook prohibits push, merge, tag, release, settings changes, paid work,
  and private data.
- The working tree contains only allowed documentation changes.
- Verification passes.

## Stop conditions

Stop without committing if:

- The maintainer does not accept an ADR decision.
- The Gist revision or SHA differs from the pinned source.
- A production file must change to complete this task.
- A requirement would add arbitrary UI or code surfaces.
- The worktree is not clean before task changes.

## Next task gate

`TASK-01` may start only from the exact completion commit reported for this task
and only while the ADR status is `Accepted`.
