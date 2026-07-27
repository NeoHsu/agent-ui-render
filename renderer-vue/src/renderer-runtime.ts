import { type Component, createApp } from "vue";
import AgentUiRenderer from "./AgentUiRenderer.vue";
import type { Report } from "./types.js";

export type AgentUiRuntime = {
	mount: (root: Element, input: Report) => void;
	readEmbeddedPayload: (id?: string) => Report;
	autoMount: () => void;
};

export function createAgentUiRuntime(
	advancedChartComponent?: Component,
): AgentUiRuntime {
	function mount(root: Element, input: Report): void {
		createApp(AgentUiRenderer, { input, advancedChartComponent }).mount(root);
	}

	function readEmbeddedPayload(id = "agent-ui-payload"): Report {
		const payload = document.getElementById(id)?.textContent;
		if (!payload) throw new Error(`Missing embedded Agent UI payload #${id}`);
		try {
			return JSON.parse(payload) as Report;
		} catch (error) {
			throw new Error(
				`Invalid embedded Agent UI payload: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	function autoMount(): void {
		const root = document.getElementById("agent-ui-root");
		if (!root) return;
		mount(root, readEmbeddedPayload());
	}

	return { mount, readEmbeddedPayload, autoMount };
}

export function installAgentUiRuntime(runtime: AgentUiRuntime): void {
	window.AgentUiRender = runtime;
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", runtime.autoMount, {
			once: true,
		});
	} else {
		runtime.autoMount();
	}
}

declare global {
	interface Window {
		AgentUiRender?: AgentUiRuntime;
	}
}
