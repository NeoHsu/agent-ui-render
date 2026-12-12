import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { start } from "../server.ts";

export { details, filters, forecast, ranking, trend, trip } from "../../shared/fixtures.ts";

export async function connect() {
  const server = await start(0);
  const url = new URL("/mcp", server.url);
  const client = new Client({ name: "fixture-host", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(url));
  const call = (report: Record<string, unknown>) => client.callTool({ name: "show_report", arguments: { report } });
  const form = (form: Record<string, unknown>) => client.callTool({ name: "show_form", arguments: { form } });
  async function close() {
    await client.close();
    await server.stop(true);
  }
  return { client, url, call, form, close };
}
