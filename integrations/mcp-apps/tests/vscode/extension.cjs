// Test-only extension copied into a fresh development profile by vscode.smoke.ts.
// VS Code owns the chat, stdio process, tool invocation, webviews and composer.
const { createHash } = require("node:crypto");
const { appendFileSync } = require("node:fs");
const { join } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const vscode = require("vscode");
const { launch, inputs } = require("./fixtures.json");

const provider = {
  provideLanguageModelChatInformation() {
    return [{
      id: "fixture", name: "Local UI fixture", family: "fixture", version: "1",
      maxInputTokens: 32000, maxOutputTokens: 1024, capabilities: { toolCalling: true },
    }];
  },
  async provideTokenCount() { return 10; },
  async provideLanguageModelChatResponse(_model, messages, _options, progress) {
    // Compare what actually reached this provider, not the participant's output.
    const text = messages.at(-1).content.map((part) => part.value).join("");
    const digest = createHash("sha256").update(text).digest("hex");
    appendFileSync(join(__dirname, "received"), `${digest}\n`);
    progress.report(new vscode.LanguageModelTextPart("Forecast received by the local fixture."));
  },
};

exports.activate = async (context) => {
  context.subscriptions.push(
    vscode.lm.registerLanguageModelChatProvider("auir-fixture", provider),
    vscode.lm.registerMcpServerDefinitionProvider("auir-smoke.mcp", {
      provideMcpServerDefinitions() {
        return [new vscode.McpStdioServerDefinition("agent-ui-render", launch.command, launch.args, launch.env, "1")];
      },
    }),
    vscode.chat.createChatParticipant("auir-smoke.fixture", async (request, _context, stream, token) => {
      const key = request.prompt;
      if (!Object.hasOwn(inputs, key)) {
        // Never route through the default model, Copilot account or chat agent.
        const [model] = await vscode.lm.selectChatModels({ vendor: "auir-fixture", id: "fixture" });
        const result = await model.sendRequest([vscode.LanguageModelChatMessage.User(key)], {}, token);
        for await (const text of result.text) stream.markdown(text);
        return;
      }
      const suffix = key === "forecast" ? "_show_form" : "_show_report";
      for (let i = 0; i < 50 && !token.isCancellationRequested; i++) {
        const tool = vscode.lm.tools.find(({ name }) => name.startsWith("mcp_agent-ui-") && name.endsWith(suffix));
        if (tool) {
          await vscode.lm.invokeTool(tool.name, {
            input: inputs[key], toolInvocationToken: request.toolInvocationToken,
          }, token);
          stream.markdown(`Local fixture: ${key}.`);
          return;
        }
        await delay(200);
      }
      throw new Error(`Local MCP tool not discovered: ${suffix}`);
    }),
  );
  await vscode.lm.selectChatModels({ vendor: "auir-fixture" });
  await vscode.commands.executeCommand("workbench.action.chat.open", { query: "@auir trend" });
};
