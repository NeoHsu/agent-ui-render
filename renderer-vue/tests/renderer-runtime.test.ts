import { afterEach, describe, expect, it } from "vitest";
import { nextTick } from "vue";
import {
	createAgentUiRuntime,
	installAgentUiRuntime,
} from "../src/renderer-runtime.js";

afterEach(() => {
	document.body.replaceChildren();
	document.body.className = "";
	delete document.body.dataset.theme;
	delete window.AgentUiRender;
});

function appendPayload(source: string, withRoot = false): void {
	if (withRoot) {
		const root = document.createElement("div");
		root.id = "agent-ui-root";
		document.body.append(root);
	}
	const payload = document.createElement("script");
	payload.type = "application/json";
	payload.id = "agent-ui-payload";
	payload.textContent = source;
	document.body.append(payload);
}

describe("embedded renderer runtime", () => {
	it("reads and mounts a governed embedded payload", async () => {
		appendPayload(
			'{"schema":"ui.input.normalized","version":1,"title":"Lite report"}',
			true,
		);
		const runtime = createAgentUiRuntime();
		runtime.autoMount();
		await nextTick();

		expect(document.querySelector("h1")?.textContent).toBe("Lite report");
	});

	it("keeps the standalone page theme synchronized with runtime controls", async () => {
		document.body.className = "agent-ui-standalone";
		appendPayload(
			JSON.stringify({
				schema: "ui.input.normalized",
				version: 3,
				title: "Theme report",
				themeControl: {
					light: "executive-clean",
					dark: "technical-dark",
					default: "light",
				},
				panels: [],
			}),
			true,
		);
		const runtime = createAgentUiRuntime();
		runtime.autoMount();
		await nextTick();

		expect(document.body.dataset.theme).toBe("executive-clean");
		document.querySelector<HTMLButtonElement>(".theme-toggle")?.click();
		await nextTick();
		expect(document.body.dataset.theme).toBe("technical-dark");
	});

	it("reports invalid embedded JSON without exposing parser internals", () => {
		appendPayload("{invalid");
		const runtime = createAgentUiRuntime();

		expect(() => runtime.readEmbeddedPayload()).toThrow(
			"Invalid embedded Agent UI payload",
		);
	});

	it("installs the public runtime API", () => {
		const runtime = createAgentUiRuntime();
		installAgentUiRuntime(runtime);

		expect(window.AgentUiRender).toBe(runtime);
	});
});
