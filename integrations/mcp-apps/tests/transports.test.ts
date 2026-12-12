import { TOML } from "bun";
import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { start as chatGPT } from "../../chatgpt/server.ts";
import { clientConfig, stdioLaunch } from "../config.ts";
import { start } from "../server.ts";
import { forecast, trend } from "./fixture.ts";

test("desktop, Copilot, VS Code and Codex fragments pin the same CLI without copying host settings", () => {
  const launch = stdioLaunch();
  expect([launch.command, launch.args[0], launch.env.AGENT_UI_RENDER_CLI].every(isAbsolute)).toBe(true);
  expect(Object.keys(launch.env)).toEqual(["AGENT_UI_RENDER_CLI"]);
  expect(JSON.parse(clientConfig("desktop"))).toEqual({ mcpServers: { "agent-ui-render": launch } });
  expect(JSON.parse(clientConfig("copilot"))).toEqual({
    mcpServers: { "agent-ui-render": { type: "stdio", ...launch, tools: ["show_report", "show_form"] } },
  });
  expect(JSON.parse(clientConfig("vscode"))).toEqual({ servers: { "agent-ui-render": { type: "stdio", ...launch } } });
  expect(TOML.parse(clientConfig("codex"))).toEqual({ mcp_servers: { "agent-ui-render": launch } });
  expect(() => clientConfig("unknown")).toThrow(/format/);
});

test("an invalid CLI pin never falls back to the working CLI on PATH", async () => {
  for (const [pin, issue] of [
    ["agent-ui-render", /absolute path/],
    [join(import.meta.dir, "missing-cli"), /Pinned CLI missing/],
  ] as const) {
    const client = new Client({ name: "pinned-stdio", version: "1" });
    const child = new StdioClientTransport({ ...stdioLaunch(), env: { AGENT_UI_RENDER_CLI: pin } });
    try {
      await client.connect(child);
      const result = await client.callTool({ name: "show_form", arguments: { form: forecast } });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result.content)).toMatch(issue);
    } finally {
      await client.close();
    }
  }
}, 15000);

test("PUBLIC_ORIGIN does not force ChatGPT's sandbox domain on other MCP Apps hosts", async () => {
  const origin = "https://reports.example.com";
  for (const serve of [start, chatGPT]) {
    const http = await serve(0, origin);
    const client = new Client({ name: "local-origin", version: "1" });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", http.url), {
        requestInit: { headers: { Origin: origin } },
      }));
      const [resource] = (await client.listResources()).resources;
      const [content] = (await client.readResource({ uri: resource.uri })).contents;
      for (const item of [resource, content]) {
        if (serve === chatGPT) expect(item._meta?.ui).toHaveProperty("domain", origin);
        else expect(item._meta?.ui).not.toHaveProperty("domain");
      }
    } finally {
      await client.close();
      await http.stop(true);
    }
  }
}, 15000);

test("standard stdio serves the same reports, forms and widget as ChatGPT HTTP without host aliases", async () => {
  const http = await chatGPT(0);
  const desktop = new Client({ name: "local-stdio", version: "1" });
  const web = new Client({ name: "web", version: "1" });
  // Reproduce a desktop client rewriting PATH after it loads the fragment.
  const launch = stdioLaunch();
  const child = new StdioClientTransport({ ...launch, env: { ...launch.env, PATH: tmpdir() }, cwd: tmpdir() });
  try {
    await desktop.connect(child);
    await web.connect(new StreamableHTTPClientTransport(new URL("/mcp", http.url)));
    const tools = (await desktop.listTools()).tools;
    const chatTools = (await web.listTools()).tools;
    expect(tools.map((t) => t.name).sort()).toEqual(["show_form", "show_report"]);
    const [{ uri }] = (await desktop.listResources()).resources;
    for (const tool of tools) {
      const chatTool = chatTools.find((t) => t.name === tool.name);
      if (!chatTool) {
        throw new Error(`Missing ChatGPT tool: ${tool.name}`);
      }
      expect(tool.inputSchema).toEqual(chatTool.inputSchema);
      expect(tool._meta?.ui).toEqual(chatTool._meta?.ui);
      expect(tool._meta?.["openai/outputTemplate"]).toBeUndefined();
      expect(chatTool._meta?.["openai/outputTemplate"]).toBe(uri);
    }
    const resource = await desktop.readResource({ uri });
    expect(resource.contents[0].mimeType).toBe("text/html;profile=mcp-app");
    expect(resource.contents[0]._meta?.ui).not.toHaveProperty("domain");
    expect(resource.contents).toEqual((await web.readResource({ uri })).contents);
    const bad = await desktop.callTool({ name: "show_form", arguments: { form: { ...forecast, title: "<script>bad</script>" } } });
    expect(bad.isError).toBe(true);
    for (const request of [
      { name: "show_form", arguments: { form: forecast } },
      { name: "show_report", arguments: { report: trend } },
    ]) {
      const result = await desktop.callTool(request);
      expect(result.isError).not.toBe(true);
      const chat = await web.callTool(request);
      expect(result.content).toEqual(chat.content);
      expect(result.structuredContent).toEqual(chat.structuredContent);
      expect(result._meta).toEqual(chat._meta);
      if (request.name === "show_form") {
        expect(JSON.stringify(result.structuredContent)).toContain("每月成長率");
        expect(JSON.stringify(result.structuredContent)).not.toContain("140000");
      }
    }
  } finally {
    await Promise.all([desktop.close(), web.close(), http.stop(true)]);
  }
}, 15000);
