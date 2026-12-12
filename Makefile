.DEFAULT_GOAL := help

.PHONY: help setup dev generate generated-check version-check performance-check dist-smoke-check screenshot-check typecheck msrv lint test discord-test teams-test teams-smoke pi-test pi-host-test mcp-setup mcp-serve mcp-test mcp-smoke claude-code-smoke vscode-smoke chatgpt-setup chatgpt-serve chatgpt-test chatgpt-smoke coverage audit deny secrets-check security-check docs-check examples-check workflow-check workflow-security-check check pr-check verify-release visual-smoke showcase-screenshots v3-showcase-screenshots interaction-smoke clean

help: ## Show available project commands.
	@awk 'BEGIN {FS = ":.*##"} /^[a-zA-Z0-9_-]+:.*##/ {printf "%-20s %s\n", $$1, $$2}' Makefile

setup: ## Recreate development dependencies from the frozen Vue lockfile.
	@echo "If tools are missing, run: mise install"
	rm -rf renderer-vue/node_modules
	(cd renderer-vue && bun install --frozen-lockfile)

dev: generate ## Build embedded assets and print the CLI help from source.
	cargo run -- --help

generate: ## Build embedded Vue renderer assets under generated/.
	(cd renderer-vue && bun run build)

generated-check: generate ## Fail when a frozen build changes staged generated assets.
	./scripts/check-generated.sh

version-check: ## Verify Cargo, Skill, lockfile, and release versions agree.
	python3 scripts/sync_version.py --check

performance-check: generate ## Enforce renderer bundle size budgets.
	bun scripts/check-performance-budgets.ts

dist-smoke-check: ## Self-test archive and installer verification.
	python3 scripts/smoke-dist-artifacts.py self-test

typecheck: ## Run Vue and Rust type checks.
	(cd renderer-vue && bun run typecheck)
	cargo check --workspace --all-targets --locked

msrv: ## Check all Rust targets with the declared minimum supported Rust version.
	cargo +1.91 check --workspace --all-targets --locked

lint: typecheck ## Run Biome, rustfmt, and clippy checks.
	(cd renderer-vue && bun run lint)
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets --locked -- -D warnings

discord-test: ## Check Discord messages, attachments and private forms without a Bot token.
	cargo build --locked -p agent-ui-render
	(cd integrations/discord && bun install --frozen-lockfile --ignore-scripts && bun run typecheck)
	AGENT_UI_RENDER_CLI="$(abspath $(or $(CARGO_TARGET_DIR),target))/debug/agent-ui-render" bun test ./integrations/discord/tests

teams-test: ## Check Teams Adaptive Cards and user-specific interactions with a local Bot fixture.
	cargo build --locked -p agent-ui-render
	(cd integrations/teams && bun install --frozen-lockfile --ignore-scripts && bun run typecheck)
	AGENT_UI_RENDER_CLI="$(abspath $(or $(CARGO_TARGET_DIR),target))/debug/agent-ui-render" bun test ./integrations/teams/tests

teams-smoke: teams-test ## Exercise the Adaptive Cards SDK offline with synthetic Teams invokes.
	CHROME_BIN="$$(bash -c 'source scripts/lib/browser.sh; find_chrome')" \
		AGENT_UI_RENDER_CLI="$(abspath $(or $(CARGO_TARGET_DIR),target))/debug/agent-ui-render" bun integrations/teams/tests/cards.smoke.ts

pi-test: ## Test the optional Pi inline report adapter against this checkout's Rust planner.
	cargo build --locked -p agent-ui-render
	PATH="$${CARGO_TARGET_DIR:-$(CURDIR)/target}/debug:$$PATH" bun test integrations/pi/tests

pi-host-test: pi-test ## Verify types and transcript layouts using the pinned Pi development host.
	(cd integrations/pi && bun install --frozen-lockfile --ignore-scripts && bun run typecheck)
	PATH="$${CARGO_TARGET_DIR:-$(CURDIR)/target}/debug:$$PATH" bun test integrations/pi/host-tests

mcp-setup: ## Build the checkout CLI and install pinned MCP Apps dependencies.
	cargo build --locked -p agent-ui-render
	(cd integrations/mcp-apps && bun install --frozen-lockfile --ignore-scripts)

mcp-serve: mcp-setup ## Start the standard MCP Apps HTTP server on loopback.
	PATH="$${CARGO_TARGET_DIR:-$(CURDIR)/target}/debug:$$PATH" bun integrations/mcp-apps/server.ts

chatgpt-setup: mcp-setup
chatgpt-test: mcp-test
chatgpt-smoke: mcp-smoke

chatgpt-serve: mcp-setup ## Start the HTTP adapter with ChatGPT compatibility metadata.
	PATH="$${CARGO_TARGET_DIR:-$(CURDIR)/target}/debug:$$PATH" bun integrations/chatgpt/server.ts

mcp-test: mcp-setup ## Type-check and test MCP Apps over HTTP and stdio.
	(cd integrations/mcp-apps && bun run typecheck)
	PATH="$${CARGO_TARGET_DIR:-$(CURDIR)/target}/debug:$$PATH" bun test ./integrations/mcp-apps/tests

claude-code-smoke: mcp-setup ## Check the installed Claude Code CLI against a local, synthetic model endpoint.
	bun integrations/mcp-apps/tests/claude.smoke.ts

vscode-smoke: mcp-setup ## Exercise real VS Code Chat webviews in a temporary desktop profile with a local participant.
	node integrations/mcp-apps/tests/vscode.smoke.ts

mcp-smoke: mcp-test ## Exercise the MCP Apps widget and SDK host bridge in sandboxed Chromium frames.
	CHROME_BIN="$$(bash -c 'source scripts/lib/browser.sh; find_chrome')" \
		PATH="$${CARGO_TARGET_DIR:-$(CURDIR)/target}/debug:$$PATH" bun integrations/mcp-apps/tests/widget.smoke.ts

test: generate pi-test discord-test teams-test ## Run renderer, Rust, chat adapter, and benchmark harness tests.
	(cd renderer-vue && bun run test)
	cargo test --workspace --locked
	python3 -m unittest discover -s benchmarks/token_ab -t . -p 'test_*.py'
	python3 -m unittest discover -s scripts/tests -p 'test_*.py'

coverage: generate ## Enforce Rust and Vue coverage thresholds.
	@command -v cargo-llvm-cov >/dev/null 2>&1 || { echo "cargo-llvm-cov not found. Install pinned tools with: mise install"; exit 127; }
	cargo llvm-cov --workspace --all-targets --locked --summary-only --fail-under-lines 80 --fail-under-functions 80
	(cd renderer-vue && bun run coverage)

audit: ## Run Rust and renderer dependency advisory checks.
	@command -v cargo-audit >/dev/null 2>&1 || { echo "cargo-audit not found. Install pinned tools with: mise install"; exit 127; }
	cargo audit
	(cd renderer-vue && bun audit)

deny: ## Enforce Rust dependency license, source, ban, and advisory policy.
	@command -v cargo-deny >/dev/null 2>&1 || { echo "cargo-deny not found. Install pinned tools with: mise install"; exit 127; }
	cargo deny check

secrets-check: ## Scan committed and uncommitted source files for secrets.
	@command -v gitleaks >/dev/null 2>&1 || { echo "gitleaks not found. Install pinned tools with: mise install"; exit 127; }
	gitleaks dir --redact --no-banner .

security-check: secrets-check deny audit ## Run all local security and dependency gates.

docs-check: ## Check docs/cli-reference.md against the CLI --help output.
	./scripts/check-cli-docs.sh

examples-check: ## Validate payload examples and Skill contract summaries against CLI schemas.
	./scripts/check-doc-examples.sh

workflow-check: ## Validate GitHub workflow syntax and immutable Action pins.
	./scripts/check-workflows.sh

workflow-security-check: ## Audit GitHub workflows for security weaknesses.
	@command -v zizmor >/dev/null 2>&1 || { echo "zizmor not found. Install pinned tools with: mise install"; exit 127; }
	zizmor --persona pedantic --min-severity medium --min-confidence medium .

screenshot-check: ## Verify committed v3 PNG completeness and dimensions.
	./scripts/capture-v3-showcase.sh --verify-only

check: generated-check version-check performance-check dist-smoke-check screenshot-check security-check lint msrv test coverage docs-check examples-check workflow-check workflow-security-check verify-release interaction-smoke ## Run the full local release-quality check suite.
	./scripts/check-generated.sh

pr-check: ## Check the diff, then run the complete local pull-request gate.
	git diff --check
	$(MAKE) check

verify-release: generated-check version-check ## Run release binary smoke verification.
	./scripts/verify-release.sh

visual-smoke: generate ## Build visual smoke HTML artifacts under target/visual-smoke/.
	./scripts/visual-smoke.sh

showcase-screenshots: ## Regenerate all README showcase screenshots.
	./scripts/capture-theme-showcase.sh
	./scripts/capture-v3-showcase.sh

v3-showcase-screenshots: ## Regenerate synthetic v3 light, dark, and mobile screenshots.
	./scripts/capture-v3-showcase.sh

interaction-smoke: ## Exercise v2 charts and v3 report interactions in headless Chrome.
	./scripts/interaction-smoke.sh

clean: ## Remove Rust and visual smoke build artifacts.
	cargo clean
	rm -rf target/visual-smoke
