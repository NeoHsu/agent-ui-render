import { createHash } from "node:crypto";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formInstructions, formPrompt } from "../shared/form.ts";
import { planForm, planReport } from "../shared/planner.ts";
import { type Card, plain, summaryText } from "../shared/snapshot.ts";
import { formSchema } from "./form.ts";

// Only trusted, local code is bundled. The same immutable resource can serve
// every conversation; report data arrives separately, via the host bridge.
export async function bundleWidget() {
  const build = await Bun.build({
    entrypoints: [`${import.meta.dir}/widget/index.ts`],
    target: "browser",
    format: "iife",
    minify: true,
  });
  if (!build.success || build.outputs.length !== 1) throw new Error("Failed to bundle the report widget");
  const js = (await build.outputs[0].text()).replace(/<\/script/gi, "<\\/script");
  const css = await Bun.file(`${import.meta.dir}/../web/style.css`).text();
  const hash = (text: string) => createHash("sha256").update(text).digest("base64");
  const policy = `default-src 'none'; base-uri 'none'; form-action 'none'; script-src 'sha256-${hash(js)}'; style-src 'sha256-${hash(css)}'`;
  const text = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>Agent UI Render</title><style>${css}</style></head><body><main aria-live="polite">Loading…</main><script>${js}</script></body></html>`;
  const id = createHash("sha256").update(text).digest("hex").slice(0, 16);
  return { uri: `ui://agent-ui-render/report-${id}.html`, mimeType: RESOURCE_MIME_TYPE, text };
}

type Widget = Awaited<ReturnType<typeof bundleWidget>>;
const instructions = `Display a small inline report from facts already available in the conversation. Use one view per answer. Example report: {"version":1,"t":"Revenue","d":[["sales",[["month","s"],["revenue","cur","USD"]],[["Jan",10],["Feb",12]]]],"v":[["t",0,0,[1]]]}. For a chronological trend use ["t",0,0,[1]]; for a descending ranking use ["b",0,0,[1]] with one numeric change or amount per category; for details use ["r",0]; for one number use m:[["Revenue",12,"cur","USD"]]. Do not duplicate a chart as a table. Recompute from the full original source on follow-ups, preserving dates, filters and baseline. Ask for missing dimensions. This does not read files or fetch data. Preview: 5 blocks, 10 rows, 4 columns.`;

// Keep chart geometry and longer previews out of the model context.
function factsForModel(card: Card) {
  const { title, text, columns, totalRows, chart } = card;
  if (chart?.kind === "line") {
    const { labels } = chart;
    const rows = labels.length <= 3 ? labels : [labels[0], labels[labels.length - 1]];
    return { kind: "trend", title, columns, rows, totalRows };
  }
  if (card.rows)
    return {
      kind: chart?.kind ?? "records",
      title,
      text,
      columns,
      rows: card.rows.slice(0, chart ? 5 : 3),
      totalRows,
      omittedColumns: card.omittedColumns,
    };
  return { kind: card.metric ? "metric" : "text", title, text };
}

// A transport's allowed origin is not a portable widget sandbox domain.
// Only an adapter that knows the host's domain format should opt into one.
type WidgetOptions = { domain?: string; toolMeta?: (uri: string) => Record<string, string> };

export function createServer(widget: Widget, signal: AbortSignal, options: WidgetOptions = {}) {
  const server = new McpServer({ name: "agent-ui-render", version: "1.0.0" });
  const meta = {
    ui: {
      prefersBorder: true,
      ...(options.domain ? { domain: options.domain } : {}),
      csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
    },
  };
  registerAppResource(server, "report", widget.uri, { _meta: meta }, async () => ({
    contents: [{ ...widget, _meta: meta }],
  }));
  const toolMeta = {
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true },
    _meta: {
      ui: { resourceUri: widget.uri, visibility: ["model"] as ["model"] },
      ...options.toolMeta?.(widget.uri),
    },
  };
  registerAppTool(
    server,
    "show_report",
    {
      title: "Show inline report",
      description: instructions,
      // The envelope is typed; the Rust planner owns compact v1–v3 semantics.
      inputSchema: z.strictObject({
        report: z
          .looseObject({
            version: z.int().describe("Compact version 1, 2 or 3; prefer 1"),
            t: z.string().optional().describe("Report title including time range"),
            s: z.string().optional().describe("Short summary or caveat"),
            d: z
              .array(z.unknown())
              .optional()
              .describe("Datasets: [id, [[key, type, unit?, label?], ...], rows]"),
            m: z.array(z.unknown()).optional().describe("Literal metrics: [label, value, format?, unit?]"),
            v: z
              .array(z.unknown())
              .optional()
              .describe("Views referencing zero-based dataset and column indexes"),
          })
          .describe("Compact report object with t, s, d, m and/or v, not HTML or a file path"),
      }),
      ...toolMeta,
    },
    async ({ report }, context) => {
      try {
        const snapshot = await planReport(report, AbortSignal.any([signal, context.mcpReq.signal]));
        const facts = summaryText(snapshot);
        return {
          content: [{ type: "text", text: facts }],
          structuredContent: {
            title: snapshot.title,
            summary: snapshot.summary,
            views: snapshot.cards.map(factsForModel),
            omittedBlocks: snapshot.omittedBlocks,
          },
          _meta: { snapshot },
        };
      } catch (error) {
        const text = error instanceof Error ? plain(error.message, 1000) : "Report planning failed.";
        return { isError: true, content: [{ type: "text", text }] };
      }
    },
  );
  registerAppTool(
    server,
    "show_form",
    {
      title: "Show interactive form",
      description: formInstructions,
      inputSchema: z.strictObject({ form: formSchema }),
      ...toolMeta,
    },
    async ({ form }, context) => {
      try {
        const validated = await planForm(form, AbortSignal.any([signal, context.mcpReq.signal]));
        const text = formPrompt(validated);
        return {
          content: [{ type: "text", text }],
          // Some clients (including Claude Code) pass ONLY structuredContent
          // to the model. Keep the same questions available on both paths.
          structuredContent: { title: validated.title, awaitingInput: true, prompt: text },
          _meta: { form: validated },
        };
      } catch (error) {
        const text = error instanceof Error ? plain(error.message, 1000) : "Form validation failed.";
        return { isError: true, content: [{ type: "text", text }] };
      }
    },
  );
  return server;
}

const REQUEST_LIMIT = 320 * 1024;
export async function start(port = 8787, publicOrigin?: string, options?: WidgetOptions) {
  if (publicOrigin && (!publicOrigin.startsWith("https://") || new URL(publicOrigin).origin !== publicOrigin)) {
    throw new Error("PUBLIC_ORIGIN must be an exact HTTPS origin without a path or trailing slash.");
  }
  const widget = await bundleWidget();
  let active = 0;
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    maxRequestBodySize: REQUEST_LIMIT,
    idleTimeout: 15,
    async fetch(request, listener) {
      const host = request.headers.get("host");
      const origin = request.headers.get("origin");
      const local = host === `127.0.0.1:${listener.port}` || host === `localhost:${listener.port}`;
      if (!local && (!publicOrigin || host !== new URL(publicOrigin).host)) return new Response(null, { status: 403 });
      if (origin && origin !== publicOrigin && !(local && origin === `http://${host}`))
        return new Response(null, { status: 403 });
      if (new URL(request.url).pathname !== "/mcp") return new Response(null, { status: 404 });
      if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
      // A legacy batch must not multiply the per-request planner budget.
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return Response.json(
          { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } },
          { status: 400 },
        );
      }
      if (Array.isArray(body))
        return Response.json(
          { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Send one MCP message per request" } },
          { status: 400 },
        );
      if (active >= 4) return new Response(null, { status: 429, headers: { "Retry-After": "1" } });
      // Stateless JSON responses. Never reuse a transport, tool result or user session across requests.
      const mcp = createServer(widget, request.signal, options);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
        maxRequestBodySize: REQUEST_LIMIT,
      });
      active++;
      try {
        await mcp.connect(transport);
        const response = await transport.handleRequest(request, { parsedBody: body });
        response.headers.set("Cache-Control", "no-store");
        return response;
      } finally {
        active--;
        await mcp.close();
      }
    },
    error() {
      return new Response("MCP request failed", { status: 500 });
    },
  });
}

export async function serveFromEnv(launch: typeof start) {
  const server = await launch(Number(Bun.env.PORT ?? 8787), Bun.env.PUBLIC_ORIGIN);
  console.log(`agent-ui-render MCP: ${new URL("/mcp", server.url)} (loopback only)`);
}

if (import.meta.main) await serveFromEnv(start);
