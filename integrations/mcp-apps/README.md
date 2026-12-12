# Inline reports and forms with MCP Apps

One server provides two read-only tools, `show_report` and `show_form`. The
Rust CLI validates inputs. A fixed, self-contained web widget renders the tool
result in clients that implement [MCP Apps](https://modelcontextprotocol.io/extensions/client-matrix).
The [ChatGPT entry point](../chatgpt/README.md) adds a compatibility alias;
[Pi](../pi/README.md) uses the same data semantics with native terminal controls.

## Local desktop or CLI: stdio

From the root of a trusted checkout with Rust and Bun (tested with 1.3.14),
build the matching CLI and install the pinned server dependencies. Then run
**one** of the config commands for the format your client accepts:

```sh
make mcp-setup
bun integrations/mcp-apps/config.ts desktop  # mcpServers JSON: Claude Code, Claude Desktop or Cursor
bun integrations/mcp-apps/config.ts copilot  # native Copilot mcp-config.json (also for VS Code Copilot)
bun integrations/mcp-apps/config.ts vscode   # editor-managed servers JSON for VS Code Local mcp.json
bun integrations/mcp-apps/config.ts codex    # mcp_servers TOML for Codex config.toml
```

These print local absolute paths, not credentials. Review the fragment and
merge only the new server entry into your own settings; do not overwrite other
servers or commit machine-specific paths. No settings are changed by these
commands. Restart or refresh your client. It launches `stdio.ts` as a child
without a port, proxy or tunnel. Your chat client may still require an account.
Keep `../web/` and `../shared/` alongside the server. Rebuild after pulling Rust
changes. Regenerate the fragment if you move the checkout, build directory or
Bun, or if an older fragment only set `PATH`. The new `AGENT_UI_RENDER_CLI`
entry pins the absolute path to the matching binary. A desktop client can
reorder `PATH` and accidentally run a global CLI without form validation.

### VS Code: choose the configuration for the active chat

For new Copilot sessions, use the `copilot` fragment in the runtime's
`$COPILOT_HOME/mcp-config.json` (default `~/.copilot/mcp-config.json`). It
exposes only `show_report` and `show_form`; permissions still apply. Check
**Chat: Open Customizations → MCP Servers** and `chat.mcp.apps.enabled`.
`copilot mcp get agent-ui-render` checks registration, not tool execution.
For editor-managed **Local** sessions only, use `vscode` instead. Profile
`mcp.json` and `code --add-mcp` target the legacy editor format. Don't install
both versions for the same session. See [VS Code's MCP configuration reference](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration).

### Claude Desktop: local test

After signing in yourself, use **Settings → Developer → Edit Config**, merge
the `desktop` entry into `claude_desktop_config.json`, fully quit and reopen
Claude. Ask for the [forecast](#try-interactive-forms). A local stdio server
has no URL to hash: leave `ui.domain` unset. See [Claude's setup guide](https://claude.com/docs/connectors/building/mcp-apps/getting-started)
and [domain troubleshooting](https://claude.com/docs/connectors/building/mcp-apps/troubleshooting#ui-domain-validation-fails).
An accepted [message request](https://claude.com/docs/connectors/building/mcp-apps/send-messages)
may still require approval or a manual send from the input box. Claude can
reject long messages (over 8,000 characters); the card never silently cuts
or retries the reviewed text.

### Claude Code: one session without changing settings

After `make mcp-setup`, run the following from the checkout to load only this
MCP configuration for one session. This launches **your regular Claude Code
session**, not the offline test. Normal account usage and permissions apply.

```sh
claude --strict-mcp-config --mcp-config "$(bun integrations/mcp-apps/config.ts desktop)"
```

Ask for the [travel form](#try-interactive-forms). In a text-only session,
expect questions and wait for the user's reply, not a completed itinerary.
The server provides the same bounded prompt via `content` and
`structuredContent.prompt` because some clients forward only the latter. It
includes labels, field types, required markers and short choices or numeric
bounds, never a submission. Long lists refer to the original tool input.

## Local Streamable HTTP

`make mcp-serve` runs the same tools at `http://127.0.0.1:8787/mcp` (override
`PORT`). Register the URL in a client on the same machine. A browser GET
returns 405; use an MCP client. Stop with `Ctrl+C`. There is no authentication;
do not publish this listener. For ChatGPT use [its existing command and approved
connection](../chatgpt/README.md#connect-a-development-workspace) instead.

## Verify the host, not just the transport

1. Check both tools appear and return useful text. Without UI, ask for missing
   answers in chat; a form definition is **not** a completed response.
2. Check the host reads the `ui://` resource with `text/html;profile=mcp-app`,
   loads it in a sandbox and delivers tool results. Merely reading the resource
   does not demonstrate visible cards.
3. Exercise the examples below. Check local edits do not request a chat turn.
   Check `message.text`, acceptance of `ui/message`, the actual transcript and
   the next model response separately. Record the host version and any fallback.

Local acceptance scope (2026-12-12):

- **Claude Code 2.1.341**: both tools ran over stdio. A local fixture verified
  the results actually forwarded to the next model request, including form
  questions without pre-filled answers. Not a native terminal widget test.
- **Codex CLI 0.175.0**: local app-server discovery, both calls and resource
  reads. No claim about inline UI or delivery.
- **VS Code 1.150.0 on macOS**: real Chat webviews via a local test participant
  and the extension-provided stdio definition. Verified the three report turns,
  forecast, protected draft, and exact reviewed text in the composer. A separate
  send to the local participant reached its fixture model once. The default
  Copilot agent requested sign-in; its cloud reply is **not** verified.
- **Copilot CLI 1.0.124**: `mcp list` and `mcp get` recognized the native user
  configuration and two allowed tool names in a temporary home. Not a tool call.
- **Claude Desktop and Cursor**: configuration examples only, not verified
  sessions. Check your client's version and workspace policy before testing.

## Try three turns

Give the assistant [`examples/pi-quarter-sales.csv`](../../examples/pi-quarter-sales.csv)
using its own file support, or paste its contents. Ask:

1. 「這季每月營收怎麼走？」 Expect a line: USD 100,000 → 120,000 → 140,000.
   Move over the plot, tap it, or focus it and use the arrow keys for exact values.
2. 「哪個產品對 1 月到 3 月的成長貢獻最多？」 Expect signed bars: 雲端 +35,000,
   服務 +7,000, 配件 +3,000, 桌面 −5,000. All bars share the zero axis.
3. 「列出前三名各自在 1 月和 3 月的金額。」 Expect a three-row table with
   both months. Previous results are independent; no session lookup is needed.

The model is responsible for reading the source and recomputing aggregates,
not inferring them from previous cards. A question about sales by region needs
more data: there is no region column. The planner validates the report contract,
not the truth of supplied totals. No upload handle, remote URL or path is fetched.

## Try interactive forms

- 「請用 show_form 做月營收試算。起始金額 140000 USD，月成長率用滑桿，範圍 -20% 到 30%，預設 10%。預測期間選 3、6、12 個月，預設 6 個月。用 growth 即時顯示折線及累計。」 At six months expect USD 248,018.54 and a future total of USD 1,188,203.94. Move the slider, then reset. No chat turn should occur.
- 「請用 show_form 收集日本旅行需求：城市、日期區間、預算、行程步調、偏好多選、是否自駕、備註。等我送出才規劃。」 Try a reversed range, correct it, review, edit and send. Check that the chat gets exactly the reviewed message, not the original defaults.
- With the CSV above: 「請用 show_form 的 filter，月份用當月一日，提供產品多選和日期區間，依日期加總營收。」 Empty selections mean all. Selecting 雲端 and February 1 through March 1, 2026 should yield USD 170,000.

Only the explicit **Send to chat** button requests a user message via MCP Apps
`ui/message`. It is not an HTML form POST or a tool action. Check the input
box and any approval prompt: VS Code filled an empty composer but did **not**
submit the turn. With an existing draft it declined the message and kept the
draft intact. Save your draft before pasting the selected text manually, or
return to editing and review again. On uncertain delivery, check the conversation
and composer before pasting. Reloading the card may reset it. **Do not use
credentials, identifiers, or sensitive data.** The host can see the tool
arguments, including any defaults and source rows, and the submitted message.

## Form contract

`show_form` accepts `{ form: { title, fields, preview? } }`. Example arguments:

```json
{
  "form": {
    "title": "Monthly revenue forecast",
    "fields": [
      {"type":"number", "label":"Revenue (USD)", "min":0, "initial":140000, "required":true},
      {"type":"slider", "label":"Monthly growth (%)", "min":-20, "max":30, "initial":10},
      {"type":"select", "label":"Months", "options":["3","6","12"], "initial":"6", "required":true}
    ],
    "preview": {"kind":"growth", "base":0, "rate":1, "months":2, "unit":"USD"}
  }
}
```

- A definition is at most 64 KiB, with 1–12 fields. Each has a unique `label`,
  `type`, optional `initial` and optional `required`. Use `text`, `textarea`,
  `number`, `slider`, `checkbox`, `switch`, `date`, `dateRange`, `select`,
  `radio` or `multi`. Date ranges are ordered pairs of `YYYY-MM-DD` strings.
  Choices require 1–20 unique string `options`; `multi` accepts a string array.
  Required toggles must be checked. Sliders require `min`, `max`, `initial`.
  A numeric `step` requires `min`. Omit unused properties instead of sending
  `null`. No model-specified buttons, URLs or scripts.
- Optional previews reference **zero-based field indexes**. `growth` compounds
  a nonnegative `base` at monthly `rate` (−100 to 100 percentage points) for
  1–60 whole `months`; the total excludes month zero. `filter` requires `unit`,
  `rows` (1–500 `[YYYY-MM-DD, category, amount]` tuples) and a `category` choice
  index and/or `range` dateRange index. Use every source row, not a report
  preview. It groups by observed date and includes both range endpoints. Both
  previews use floating-point estimates, not accounting calculations.
- The adapter pipes only the definition through the private stdin-only
  `validate-chat-form` CLI bridge. Only Rust-validated definitions go in
  `_meta.form`; the adapter never receives the widget's user edits directly.
  There is no change to compact report v1–v3 or the standalone renderers.

## Report contract and limits

- `show_report` takes `{ report: <compact v1/v2/v3 object> }`. No HTML, UI spec,
  arbitrary code, host config, or executable argument. Each call invokes
  `agent-ui-render --warnings-as-errors plan -` through stdin without a shell.
  Invalid inputs return `isError` with bounded diagnostics; repair the payload
  and call again. Both transports limit each report to 256 KiB, planning to
  ten seconds and each captured stream to 4 MiB. Only HTTP uses stateless,
  single-message POSTs with a 320 KiB body limit and four concurrent requests.
- The host receives a short text fallback and structured preview. Only the
  widget needs the bounded snapshot in result `_meta`; it is not secret.
  The immutable `ui://` resource contains no report data. It listens for MCP Apps
  tool results, not unvalidated input. All data is literal text or numeric
  geometry. No external assets, API calls, nested frames or browser storage.
- Shared Pi limits: five blocks, ten rows and four columns per view, at most
  24 sampled trend points including endpoints and bucket extrema. Ranking uses
  the full single-measure series before clipping. Panels are labelled. Advanced
  charts, ambiguous series and missing values fall back to explicitly labelled
  source rows, not a simulated computation. This is not the HTML dashboard.
- The server does not persist reports. The model, host and any proxy may see
  tool arguments and results. Redact sensitive data **before** invoking the tool.

## Verify without an account

`make mcp-test` type-checks the adapters and compares clients using stdio and
loopback HTTP. `make mcp-smoke` also runs the actual bundled widget in
sandboxed Chromium frames using the official `AppBridge` and `PostMessageTransport`
with a local test host. Set `CHROME_BIN` to
a Chrome/Chromium executable if not detected, or install the Playwright Chromium
binary matching the pinned `playwright-core`. Optionally set `CHATGPT_SCREENSHOT`
to an absolute PNG path for a local capture. `CHATGPT_FORM_SCREENSHOT` and
`CHATGPT_TRIP_SCREENSHOT` capture the calculator and preference form. The host
simulates message acceptance, refusal, errors and unavailable messaging. It
also checks that a late result cannot revive a form after teardown.

`make claude-code-smoke` is optional and needs the installed `claude` CLI with
`--bare` support. It uses a temporary home and a synthetic loopback endpoint
that emits exactly two fixed MCP calls, with no built-in tools enabled. It
checks the actual next-turn inputs, not text printed on the terminal.

`make vscode-smoke` opens a temporary VS Code desktop window (tested on macOS,
Node 26; use Node with built-in TypeScript stripping, e.g. 22.18+). By default
it runs `/Applications/Visual Studio Code.app/Contents/MacOS/Code`; override
`VSCODE_BIN` with the absolute Electron executable, not the `code` CLI. A test
extension registers the generated launch definition, a local `@auir` participant
and a deterministic language model. Playwright connects only to this process's
loopback debug port. It checks the webviews and composer, explicitly addresses
the filled draft to `@auir` and compares the received text digest with the review.
It doesn't install the extension or test native Copilot configuration discovery.
Optionally set `VSCODE_SCREENSHOTS` to a directory for test captures.

These tests require no live model or account. They do not verify cloud
registration, tool selection by a live model, or your workspace's permissions.
