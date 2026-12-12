# Inline reports and forms in ChatGPT

The ChatGPT entry point uses the [shared MCP Apps server](../mcp-apps/README.md)
and adds the `openai/outputTemplate` compatibility alias to the two tools. The
report planner, form validator, widget, HTTP path and message protocol are the
same. No Pi installation or OpenAI API key is needed. The tools do not read
files on the user's machine.

## Run locally

From this trusted checkout with Rust and Bun installed:

```sh
make chatgpt-serve
```

This builds the matching Rust CLI, installs pinned packages in `../mcp-apps/`,
bundles the widget in memory and listens on `http://127.0.0.1:8787/mcp`.
Override `PORT` if necessary. A browser GET returns 405: this is Streamable
HTTP, not a web page. Keep the process running; stop it with `Ctrl+C`.

## Connect a development workspace

Local startup does not register a plugin. Use synthetic data only. Your account
and workspace policy must allow custom MCP servers.

1. Prefer a workspace-approved **Secure MCP Tunnel** with HTTP upstream
   `http://127.0.0.1:8787/mcp`. ChatGPT cannot directly reach your laptop's
   loopback address. With a managed HTTPS reverse proxy instead, forward `/mcp`
   to the local service and set the exact external origin before launching,
   e.g. `PUBLIC_ORIGIN=https://reports.example.com make chatgpt-serve` (replace
   the example; no path or trailing slash). Preserve the external Host or
   rewrite it to the loopback host:port. This setting allows the host and
   declares the widget domain; it does not publish a port, enable TLS or
   provide authentication. The demo has no OAuth or account system. Do not
   expose it directly to the internet. Use an authenticated, rate-limited
   gateway for deployment.
2. In **ChatGPT → Plugins → + → Add custom MCP server**, select the approved
   tunnel or enter the HTTPS URL including `/mcp`. Review `show_report` and
   `show_form`, install, then select the plugin with `@` in a new conversation.
3. On upgrade, restart `make chatgpt-serve` with the same origin. Refresh tool
   discovery in the client if available: the widget URI contains a content
   hash. If the endpoint hasn't changed, try a new chat before changing the
   connection. See [OpenAI's connection guide](https://developers.openai.com/plugins/deploy/connect-chatgpt/)
   and [widget protocol](https://developers.openai.com/plugins/build/chatgpt-ui/).

## Try three turns

Upload [the synthetic CSV](../../examples/pi-quarter-sales.csv) or paste its
contents. A local filename is not an upload. Run the [three report prompts](../mcp-apps/README.md#try-three-turns).

## Try interactive forms

Try the [forecast, trip and filter prompts](../mcp-apps/README.md#try-interactive-forms).
For the trip form, record whether **Send to chat** is offered, whether the
text first lands in the input box or needs approval, and whether it appears
exactly once in the transcript and the assistant continues planning. Manual copy
and paste is useful but is not proof of direct message delivery.

### Form contract

See the [shared form example](../mcp-apps/README.md#form-contract) and
[report limits](../mcp-apps/README.md#report-contract-and-limits).

## Verify without an account

`make chatgpt-setup`, `make chatgpt-test` and `make chatgpt-smoke` remain
aliases of the [shared checks](../mcp-apps/README.md#verify-without-an-account).
They verify the compatibility alias and widget locally, not cloud registration
or the permissions of a particular workspace.
