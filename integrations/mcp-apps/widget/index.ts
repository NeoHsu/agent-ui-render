import { App } from "@modelcontextprotocol/ext-apps";
import type { Snapshot } from "../../shared/snapshot.ts";
import type { FormSpec } from "../../shared/form.ts";
import { renderForm } from "../../web/form.ts";
import { renderReport } from "../../web/report.ts";

const app = new App({ name: "agent-ui-render", version: "1.0.0" });
const root = document.querySelector("main") ?? document.body;
function theme(value?: string) {
  if (value === "dark" || value === "light") document.documentElement.style.colorScheme = value;
}
function fallbackText(data: unknown) {
  if (data && typeof data === "object" && "awaitingInput" in data && data.awaitingInput === true &&
      "prompt" in data && typeof data.prompt === "string") {
    return data.prompt;
  }
  return "No result available.";
}
app.onhostcontextchanged = (ctx) => theme(ctx.theme);
// One UI resource per tool call. A delayed result must not revive a dismissed
// form or its review while the host is waiting to unmount the iframe.
let dismissed = false;
app.onteardown = () => {
  dismissed = true;
  root.replaceChildren();
  return {};
};
// Ignore tool-input notifications. Only render the server's validated result,
// never a model-authored template, raw arguments, or the previous transaction.
app.ontoolresult = (result) => {
  if (dismissed) return;
  const message = result.content?.find((part) => part.type === "text");
  // A stripped-down result may still carry the questions. Display them as
  // literal text; never reconstruct editable controls from summary data.
  const fallback = message?.type === "text" ? message.text : fallbackText(result.structuredContent);
  const snapshot = result._meta?.snapshot as Snapshot | undefined;
  const form = result._meta?.form as FormSpec | undefined;
  try {
    if (result.isError) root.textContent = fallback;
    else if (form && Array.isArray(form.fields)) {
      const send = app.getHostCapabilities()?.message?.text
        ? async (text: string) => {
            const reply = await app.sendMessage(
              { role: "user", content: [{ type: "text", text }] },
              { timeout: 15000 },
            );
            return !reply.isError;
          }
        : undefined;
      root.replaceChildren(renderForm(form, send));
    } else if (snapshot?.version === 1 && Array.isArray(snapshot.cards))
      root.replaceChildren(renderReport(snapshot));
    else root.textContent = fallback;
  } catch {
    root.textContent = fallback;
  }
};
app.ontoolcancelled = () => {
  if (dismissed) return;
  dismissed = true;
  root.textContent = "Request cancelled.";
};
app
  .connect()
  .then(() => theme(app.getHostContext()?.theme))
  .catch(() => {
    root.textContent = "Unable to connect. See the text in the conversation.";
  });
