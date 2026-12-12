import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { bundleWidget, createServer } from "./server.ts";

// Launch directly from an MCP client, with no web listener or startup chatter
// on stdout. Each child owns one client and its own cancellation lifetime.
const lifetime = new AbortController();
const widget = await bundleWidget();
process.stdin.once("end", () => lifetime.abort());
serveStdio(() => createServer(widget, lifetime.signal));
