// Optional, local interoperability check. Claude Code is the real MCP client;
// the loopback fixture below only emits two fixed tool calls, never model output
// from an account. No agent, shell, file or network tool is enabled.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clientConfig } from "../config.ts";

const cli = Bun.which("claude");
if (!cli) throw new Error("This optional test requires Claude Code with --bare support.");
const calls = [
  { name: "mcp__agent-ui-render__show_report", input: { report: { version: 1, m: [["Revenue", 140000, "cur", "USD"]] } } },
  { name: "mcp__agent-ui-render__show_form", input: { form: {
    title: "Trip", fields: [{ type: "text", label: "City", required: true, initial: "UnconfirmedCity" }],
  } } },
];
const results: string[] = [];
let turn = 0;

// Return the same SSE events for every run, regardless of the prompt. Capture
// only the tool results actually forwarded to the next turn by the CLI.
const fixture = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/messages")
      return new Response(null, { status: 404 });
    const body = await request.json() as {
      model: string;
      tools: { name: string }[];
      messages: { content: { type: string; content: unknown; is_error?: boolean }[] }[];
    };
    const index = turn++;
    if (index > calls.length || !calls.every(({ name }) => body.tools.some((tool) => tool.name === name)))
      return new Response("Unexpected request or missing MCP tools", { status: 400 });
    if (index > 0) {
      const result = body.messages.at(-1)?.content.find((part) => part.type === "tool_result");
      if (!result || result.is_error) return new Response("Expected a successful tool result", { status: 400 });
      results.push(JSON.stringify(result.content));
    }
    const call = calls[index];
    const message = {
      id: `msg_${index}`, type: "message", role: "assistant", content: [], model: body.model,
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 },
    };
    const content_block = call
      ? { type: "tool_use", id: `toolu_${index}`, name: call.name, input: {} }
      : { type: "text", text: "" };
    const delta = call
      ? { type: "input_json_delta", partial_json: JSON.stringify(call.input) }
      : { type: "text_delta", text: "Fixture complete." };
    const events = [
      { type: "message_start", message },
      { type: "content_block_start", index: 0, content_block },
      { type: "content_block_delta", index: 0, delta },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: call ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 10 } },
      { type: "message_stop" },
    ];
    return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), {
      headers: { "Content-Type": "text/event-stream" },
    });
  },
});

const home = await mkdtemp(join(tmpdir(), "auir-claude-"));
try {
  const child = Bun.spawn([
    cli, "--bare", "--no-session-persistence", "--no-chrome", "--disable-slash-commands",
    "--strict-mcp-config", "--mcp-config", clientConfig("desktop"), "--setting-sources", "",
    "--permission-mode", "dontAsk", "--allowedTools", ...calls.map((c) => c.name), "--tools", "",
    "--system-prompt", "Synthetic MCP test.", "-p", "fixture",
  ], {
    cwd: home, stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 30000,
    env: {
      HOME: home, TMPDIR: home, PATH: process.env.PATH, CLAUDE_CONFIG_DIR: home,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1",
      ANTHROPIC_BASE_URL: `http://127.0.0.1:${fixture.port}`, ANTHROPIC_API_KEY: "local-fixture",
      ENABLE_TOOL_SEARCH: "false", NO_PROXY: "127.0.0.1,localhost",
      HTTPS_PROXY: "http://127.0.0.1:1", HTTP_PROXY: "http://127.0.0.1:1",
    },
  });
  assert.equal(await child.exited, 0, `Claude Code failed after ${turn} fixture requests`);
  assert.equal(results.length, 2);
  assert.match(results[0], /140,000 USD/);
  assert.match(results[1], /City \* \[text\]/);
  assert.match(results[1], /Awaiting user input/);
  assert.doesNotMatch(results[1], /UnconfirmedCity/);
  console.log("Claude Code: both MCP tool results reached the local fixture with questions, not defaults. No UI claim.");
} finally {
  await fixture.stop(true);
  await rm(home, { recursive: true, force: true });
}
