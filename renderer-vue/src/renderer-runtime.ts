import { type Component, createApp } from "vue";
import AgentUiRenderer from "./AgentUiRenderer.vue";
import type { Report, UITheme } from "./types.js";

export type AgentUiRuntime = {
	mount: (root: Element, input: Report) => void;
	readEmbeddedPayload: (id?: string) => Report;
	autoMount: () => void;
};

export function createAgentUiRuntime(
	advancedChartComponent?: Component,
): AgentUiRuntime {
	function mountRenderer(
		root: Element,
		input: Report,
		onThemeChange?: (theme: UITheme) => void,
	): void {
		createApp(AgentUiRenderer, {
			input,
			advancedChartComponent,
			onThemeChange,
		}).mount(root);
	}

	function mount(root: Element, input: Report): void {
		mountRenderer(root, input);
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
		mountRenderer(root, readEmbeddedPayload(), (theme) => {
			if (document.body.classList.contains("agent-ui-standalone")) {
				document.body.dataset.theme = theme;
			}
		});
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
