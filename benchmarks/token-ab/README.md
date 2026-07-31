# Token A/B benchmark

This benchmark compares two ways of producing the same self-contained report:

- `without_skill`: Claude directly authors complete HTML/CSS/JS.
- `with_skill`: Claude receives the full `agent-ui-render` skill and references,
  authors compact JSON, and the native CLI validates and renders it.

The historical baseline suite contains 10 paired cases at three complexity
levels and runs three repetitions per configuration (60 configurations total).
Both sides use the same model, effort, source facts, fresh context, repair limit,
and browser acceptance checks. The tracked published result currently describes
v0.1 commit `ca173c9`; run the harness again before making claims about a newer
Skill or renderer.

## Run

Prerequisites:

- Authenticated `claude` CLI
- `target/release/agent-ui-render`
- Google Chrome at the default macOS path (override with `--chrome`)

A full 60-configuration run requires an explicit worst-case spend envelope. For
example, the following permits at most `$18` (60 configurations × 2 attempts ×
`$0.15` per Claude invocation); choose limits appropriate for the active account:

```bash
python3 benchmarks/token-ab/run.py \
  --max-budget-usd 0.15 \
  --max-total-budget-usd 18
```

Useful options:

```bash
# One-case smoke run
python3 benchmarks/token-ab/run.py --case subscription-kpis --repetitions 1

# Resume or change concurrency using the same acknowledged spend envelope
python3 benchmarks/token-ab/run.py \
  --max-workers 4 \
  --max-budget-usd 0.15 \
  --max-total-budget-usd 18

# Also publish sanitized aggregate evidence with revision cleanliness metadata
python3 benchmarks/token-ab/run.py \
  --max-budget-usd 0.15 \
  --max-total-budget-usd 18 \
  --publish-dir benchmarks/token-ab/results/current
```

The harness rejects non-positive limits and any run whose per-attempt caps could
exceed `--max-total-budget-usd`; it never silently expands the spend envelope.
Runs are resumable. Raw responses, exact API usage, validation evidence,
screenshots, grading, and aggregate reports are written under the ignored
workspace:

```text
target/token-ab/formal-sonnet-5/iteration-1/
```

## Implementation layout

`run.py` is a compatibility launcher. The importable implementation lives under
`benchmarks/token_ab/`:

- `cli.py` validates arguments, builds jobs, and coordinates execution;
- `validation.py` performs deterministic artifact and browser acceptance checks;
- `execution.py` invokes the model and persists per-run evidence;
- `reporting.py` aggregates and publishes sanitized results;
- `common.py` owns shared paths, prompts, and spend-limit validation.

Run the harness unit tests with:

```bash
python3 -m unittest discover -s benchmarks/token_ab -t . -p 'test_*.py'
```

## Metrics

The report separates:

- main-model input and output tokens;
- cache creation/read tokens;
- all-model tokens reported by Claude Code;
- API cost;
- automated acceptance pass rate;
- cost per fully valid artifact;
- paired savings with bootstrap 95% confidence intervals.

CLI-generated HTML size is intentionally excluded from model output tokens. The
`with_skill` input total includes the full v1 Skill and its two required v1
references on every uncached invocation. `--publish-dir` copies only sanitized
aggregate files plus the base commit and working-tree cleanliness state; raw
model responses and screenshots stay in the ignored workspace unless deliberately
archived elsewhere. Treat the commit as exact evidence only when
`working_tree_clean` is `true`.
