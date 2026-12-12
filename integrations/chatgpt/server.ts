import { start as startHttp, serveFromEnv } from "../mcp-apps/server.ts";

// Keep the existing launch path and ChatGPT's compatibility alias. No host
// globals, credentials or ChatGPT-specific transport in the portable widget.
export function start(port = 8787, domain?: string) {
  return startHttp(port, domain, { domain, toolMeta: (uri) => ({ "openai/outputTemplate": uri }) });
}

if (import.meta.main) await serveFromEnv(start);
