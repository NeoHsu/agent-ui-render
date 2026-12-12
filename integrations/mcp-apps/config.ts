import { which } from "bun";
import { join, resolve } from "node:path";

// Print a fragment for manual review. Do not inspect, merge or overwrite any
// client settings, or copy the user's environment into a shareable config.
export function stdioLaunch() {
  const target = resolve(process.env.CARGO_TARGET_DIR || join(import.meta.dir, "../../target"));
  const binary = process.platform === "win32" ? "agent-ui-render.exe" : "agent-ui-render";
  return {
    command: process.execPath,
    args: [join(import.meta.dir, "stdio.ts")],
    // VS Code can prepend its own search path when starting the chat server.
    env: { AGENT_UI_RENDER_CLI: join(target, "debug", binary) },
  };
}

export function clientConfig(format: string) {
  const server = stdioLaunch();
  switch (format) {
    case "desktop":
      return JSON.stringify({ mcpServers: { "agent-ui-render": server } }, null, 2);
    case "copilot":
      return JSON.stringify({
        mcpServers: { "agent-ui-render": { type: "stdio", ...server, tools: ["show_report", "show_form"] } },
      }, null, 2);
    case "vscode":
      return JSON.stringify({ servers: { "agent-ui-render": { type: "stdio", ...server } } }, null, 2);
    case "codex":
      return [
        "[mcp_servers.agent-ui-render]",
        `command = ${JSON.stringify(server.command)}`,
        `args = ${JSON.stringify(server.args)}`,
        `env = { AGENT_UI_RENDER_CLI = ${JSON.stringify(server.env.AGENT_UI_RENDER_CLI)} }`,
      ].join("\n");
    default:
      throw new Error("Choose a config format: desktop, copilot, vscode or codex.");
  }
}

if (import.meta.main) {
  if (!which(stdioLaunch().env.AGENT_UI_RENDER_CLI)) throw new Error("Build the local CLI with make mcp-setup first.");
  console.log(clientConfig(process.argv[2]));
}
