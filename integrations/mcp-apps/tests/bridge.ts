// Browser-only fixture: exercise the actual host half of the MCP Apps protocol.
// No server forwarding, external links, storage or model calls are available.
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";

export type FrameOptions = {
  html: string;
  id: string;
  result: Parameters<AppBridge["sendToolResult"]>[0];
  delivery?: "accept" | "reject" | "error";
};

declare global {
  interface Window {
    mountApp: typeof mountApp;
    bridges: Map<string, AppBridge>;
  }
}

async function mountApp({ html, id, result, delivery }: FrameOptions) {
  const frame = document.createElement("iframe");
  frame.id = id;
  frame.setAttribute("sandbox", "allow-scripts");
  frame.style.cssText = "display:block;width:100%;border:0";
  document.body.append(frame);
  const source = frame.contentWindow;
  if (!source) throw new Error("Missing iframe window");
  const bridge = new AppBridge(
    null,
    { name: "fixture", version: "1" },
    delivery ? { message: { text: {} } } : {},
    { hostContext: { theme: "light" } },
  );
  window.bridges.set(id, bridge);
  bridge.addEventListener("sizechange", ({ height }) => {
    if (height) frame.height = String(height);
  });
  bridge.addEventListener("initialized", async () => {
    await bridge.sendToolInput({ arguments: { report: { t: "UNVALIDATED" } } });
    await bridge.sendToolResult(result);
  });
  if (delivery) {
    bridge.onmessage = async (params) => {
      frame.dataset.sent = String(Number(frame.dataset.sent ?? 0) + 1);
      frame.dataset.payload = JSON.stringify(params);
      if (delivery === "error") throw new Error("denied");
      return delivery === "accept" ? {} : { isError: true };
    };
  }
  // Detect forbidden attempts even if the host would reject them itself.
  window.addEventListener("message", (event) => {
    if (event.source !== source) return;
    const method = event.data?.method;
    if (method === "tools/call" || method === "ui/update-model-context" || (!delivery && method === "ui/message"))
      console.error(`Unexpected widget call: ${method}`);
  });
  await bridge.connect(new PostMessageTransport(source, source));
  frame.srcdoc = html;
}

window.bridges = new Map();
window.mountApp = mountApp;
