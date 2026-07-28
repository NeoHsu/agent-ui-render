import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type App,
	type Component,
	createApp,
	defineComponent,
	h,
	nextTick,
	onMounted,
	onUnmounted,
} from "vue";
import AgentUiRenderer from "../src/AgentUiRenderer.vue";
import type { Report } from "../src/types.js";

const footerText =
	"Structured report generated from validated input; payload text was escaped.";
const activeApps: App[] = [];

const report: Report = {
	schema: "ui.input.normalized",
	version: 1,
	title: "Quarterly Review",
	summary: "Validated report summary.",
	theme: "executive-clean",
	density: "compact",
	emphasis: "subtle",
	alerts: [
		{ level: "warning", title: "Data caveat", content: "Partial period." },
	],
	metrics: [
		{ label: "Revenue", value: 125_000, format: "currency", unit: "USD" },
	],
	insights: ["Revenue increased."],
	markdown: [{ title: "Narrative", content: "Source-faithful **analysis**." }],
	datasets: {
		results: {
			columns: [
				{ key: "name", label: "Name", type: "string" },
				{ key: "amount", label: "Amount", type: "number" },
				{ key: "status", label: "Status", type: "string" },
			],
			rows: [["Alpha", 125_000, "confirmed"]],
		},
	},
	views: [
		{
			intent: "precise_records",
			data: "results",
			columns: ["name", "status"],
			title: "Selected records",
		},
	],
	assumptions: ["The period is incomplete."],
};

const panelReport: Report = {
	schema: "ui.input.normalized",
	version: 3,
	title: "Portfolio Review",
	themeControl: {
		light: "executive-clean",
		dark: "technical-dark",
		default: "light",
	},
	metrics: [{ label: "Global metric", value: 10 }],
	markdown: [{ title: "Global narrative", content: "# Global depth" }],
	datasets: {
		results: {
			columns: [
				{ key: "name", label: "Name", type: "string" },
				{ key: "amount", label: "Amount", type: "number" },
			],
			rows: [["Alpha", 10]],
		},
	},
	panels: [
		{
			id: "overview",
			label: "Overview",
			title: "Overview panel",
			summary: "Overview summary.",
			methodology: "Validated **overview** method.",
			insights: ["Panel insight."],
			markdown: [{ title: "Panel narrative", content: "# Panel depth" }],
			views: [
				{
					intent: "precise_records",
					data: "results",
					title: "Panel records",
					layout: "half",
				},
			],
		},
		{
			id: "details",
			label: "Details",
			insights: ["Details insight."],
		},
	],
};

type RendererOverrides = {
	theme?: "report-light" | "technical-dark" | "executive-clean";
	syncFragment?: boolean;
};

function renderReport(
	input: Report,
	advancedChartComponent?: Component,
	overrides: RendererOverrides = {},
): HTMLElement {
	const host = document.createElement("div");
	document.body.append(host);
	const app = createApp({
		render: () =>
			h(AgentUiRenderer, { input, advancedChartComponent, ...overrides }),
	});
	activeApps.push(app);
	app.mount(host);
	const root = host.querySelector<HTMLElement>(".agent-ui-render");
	if (!root) throw new Error("AgentUiRenderer did not mount its report root");
	return root;
}

function textFor(root: HTMLElement, selector: string): string {
	const element = root.querySelector(selector);
	if (!element) throw new Error(`Missing rendered element ${selector}`);
	return element.textContent?.trim() ?? "";
}

function textList(root: HTMLElement, selector: string): string[] {
	return [...root.querySelectorAll(selector)].map(
		(element) => element.textContent?.trim() ?? "",
	);
}

function expectOrderedText(root: HTMLElement, values: string[]): void {
	const text = root.textContent ?? "";
	let previousIndex = -1;
	for (const value of values) {
		const index = text.indexOf(value);
		expect(
			index,
			`${value} should render after the previous block`,
		).toBeGreaterThan(previousIndex);
		previousIndex = index;
	}
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
	window.history.replaceState(null, "", "/");
	vi.restoreAllMocks();
});

describe("AgentUiRenderer", () => {
	it("renders governed blocks in order with projected records", () => {
		const root = renderReport(report);

		expect({
			theme: root.dataset.theme,
			density: root.dataset.density,
			emphasis: root.dataset.emphasis,
		}).toEqual({
			theme: "executive-clean",
			density: "compact",
			emphasis: "subtle",
		});
		expect(textList(root, "th")).toEqual(["Name", "Status"]);
		expectOrderedText(root, [
			"Quarterly Review",
			"Data caveat",
			"Revenue",
			"Revenue increased.",
			"Narrative",
			"Selected records",
			"The period is incomplete.",
			footerText,
		]);
	});

	it("omits absent optional blocks but keeps provenance", () => {
		const root = renderReport({ schema: "ui.input.normalized", version: 2 });

		expect(textFor(root, "h1")).toBe("Agent UI Report");
		expect(root.querySelector(".alerts")).toBeNull();
		expect(root.querySelector(".metrics")).toBeNull();
		expect(root.querySelector(".report-views")).toBeNull();
		expect(textFor(root, "footer")).toBe(footerText);
	});

	it("renders v3 global and active panel content with explicit heading context", () => {
		const root = renderReport(panelReport);
		const tabs = [...root.querySelectorAll<HTMLButtonElement>("[role='tab']")];
		const panels = [
			...root.querySelectorAll<HTMLElement>("[role='tabpanel']"),
		];

		expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
			"Overview",
			"Details",
		]);
		expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual([
			"true",
			"false",
		]);
		expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1]);
		expect(panels).toHaveLength(2);
		expect(panels[0]?.hidden).toBe(false);
		expect(panels[1]?.hidden).toBe(true);
		expect(tabs[0]?.getAttribute("aria-controls")).toBe(panels[0]?.id);
		expect(panels[0]?.getAttribute("aria-labelledby")).toBe(tabs[0]?.id);
		expect(textFor(root, ".report-panel h2")).toBe("Overview panel");
		expect(textList(root, ".report-content h3")).toContain("Global depth");
		expect(textList(root, ".report-panel h3")).toEqual(
			expect.arrayContaining(["Key insights", "Panel narrative", "Panel records"]),
		);
		expect(textList(root, ".report-panel h4")).toContain("Panel depth");
		expect(
			root.querySelector("[data-view-layout='half']"),
		).not.toBeNull();
		expect(root.textContent).not.toContain("Details insight.");
	});

	it("synchronizes fragment, tabs, and active panel state", async () => {
		window.history.replaceState(null, "", "/#panel=details");
		const historyLength = window.history.length;
		const root = renderReport(panelReport);
		await nextTick();
		const tabs = root.querySelectorAll<HTMLButtonElement>("[role='tab']");
		const panels = root.querySelectorAll<HTMLElement>("[role='tabpanel']");

		expect(tabs.item(1).getAttribute("aria-selected")).toBe("true");
		expect(panels.item(0).hidden).toBe(true);
		expect(panels.item(1).hidden).toBe(false);
		expect(root.textContent).toContain("Details insight.");
		tabs.item(0).click();
		await nextTick();

		expect(window.location.hash).toBe("#panel=overview");
		expect(window.history.length).toBe(historyLength);
		expect(tabs.item(0).getAttribute("aria-selected")).toBe("true");
		expect(panels.item(0).hidden).toBe(false);
		expect(panels.item(1).hidden).toBe(true);
	});

	it("keeps host theme authoritative and otherwise exposes runtime toggle", async () => {
		const controlled = renderReport(panelReport);
		const toggle = controlled.querySelector<HTMLButtonElement>(".theme-toggle");
		if (!toggle) throw new Error("Missing runtime theme toggle");
		expect(controlled.dataset.theme).toBe("executive-clean");
		toggle.click();
		await nextTick();
		expect(controlled.dataset.theme).toBe("technical-dark");

		const overridden = renderReport(panelReport, undefined, {
			theme: "report-light",
		});
		expect(overridden.dataset.theme).toBe("report-light");
		expect(overridden.querySelector(".theme-toggle")).toBeNull();
	});

	it("keeps global charts mounted while replacing active panel charts", async () => {
		let mounts = 0;
		let unmounts = 0;
		const advancedChart = defineComponent({
			setup: () => {
				onMounted(() => {
					mounts += 1;
				});
				onUnmounted(() => {
					unmounts += 1;
				});
				return () => h("div", { class: "advanced-chart-test" }, "Advanced");
			},
		});
		const chart = {
			intent: "chart" as const,
			data: "results",
			chart: "line",
			datasets: ["results"],
			spec: { mark: "line" },
		};
		const root = renderReport(
			{
				schema: "ui.input.normalized",
				version: 3,
				datasets: panelReport.datasets,
				views: [chart],
				panels: [
					{ id: "first", label: "First", views: [chart] },
					{ id: "second", label: "Second", views: [chart] },
				],
			},
			advancedChart,
		);

		expect(mounts).toBe(2);
		expect(unmounts).toBe(0);
		expect(root.querySelectorAll(".advanced-chart-test")).toHaveLength(2);
		root
			.querySelectorAll<HTMLButtonElement>("[role='tab']")
			.item(1)
			.click();
		await nextTick();

		expect(mounts).toBe(3);
		expect(unmounts).toBe(1);
		expect(root.querySelectorAll(".advanced-chart-test")).toHaveLength(2);
	});

	it("injects the advanced chart runtime only when supplied", () => {
		const advancedChart = defineComponent({
			setup: () => () => h("div", { class: "advanced-chart-test" }, "Advanced"),
		});
		const root = renderReport(
			{
				schema: "ui.input.normalized",
				version: 2,
				datasets: { results: { columns: [], rows: [] } },
				views: [
					{
						intent: "chart",
						data: "results",
						chart: "line",
						datasets: ["results"],
						spec: { mark: "line" },
					},
				],
			},
			advancedChart,
		);

		expect(textFor(root, ".advanced-chart-test")).toBe("Advanced");
		expect(root.querySelector(".chart-render-error")).toBeNull();
	});
});
