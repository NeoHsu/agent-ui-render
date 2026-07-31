import { afterEach, describe, expect, it } from "vitest";
import { type App, createApp, h } from "vue";
import ChartPreview from "../src/components/ChartPreview.vue";
import type { Dataset, ViewIntent } from "../src/types.js";

const activeApps: App[] = [];
const temporalDataset: Dataset = {
	columns: [
		{ key: "period", label: "Period", type: "string" },
		{ key: "revenue", label: "Revenue", type: "currency", unit: "USD" },
		{ key: "profit", label: "Profit", type: "currency", unit: "USD" },
	],
	rows: [
		["Q1", 100, 20],
		["Q2", 120, 30],
		["Q3", 140, 35],
	],
};

function view(
	intent: ViewIntent["intent"],
	overrides: Partial<ViewIntent> = {},
): ViewIntent {
	return {
		intent,
		data: "report",
		x: "period",
		measures: ["revenue"],
		title: `${intent} preview`,
		...overrides,
	};
}

function renderPreview(input: ViewIntent, dataset = temporalDataset): HTMLElement {
	const host = document.createElement("div");
	document.body.append(host);
	const app = createApp({
		render: () =>
			h(ChartPreview, {
				dataset,
				view: input,
				fallbackCaption: "Fallback records",
			}),
	});
	activeApps.push(app);
	app.mount(host);
	return host;
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
});

describe("ChartPreview", () => {
	it.each([
		[view("trend"), ".line-chart"],
		[
			view("relationship", { x: "revenue", measures: ["profit"] }),
			".scatter-chart",
		],
		[view("composition"), ".pie-chart"],
		[
			view("comparison", { measures: ["revenue", "profit"] }),
			".vertical-bar-chart",
		],
	] as const)("renders the governed chart selected for %s", (input, selector) => {
		expect(renderPreview(input).querySelector(selector)).not.toBeNull();
	});

	it("falls back to a table when no governed chart model is available", () => {
		const textOnlyDataset: Dataset = {
			columns: [{ key: "period", label: "Period", type: "string" }],
			rows: [["Q1"], ["Q2"]],
		};
		const root = renderPreview(
			view("precise_records", { measures: [] }),
			textOnlyDataset,
		);
		expect(root.querySelector(".table-wrap")?.getAttribute("aria-label")).toBe(
			"Fallback records",
		);
	});

	it("renders horizontal bars for non-temporal categories", () => {
		const categorical: Dataset = {
			columns: temporalDataset.columns,
			rows: [
				["North", 100, 20],
				["South", 120, 30],
			],
		};
		const root = renderPreview(view("comparison"), categorical);
		expect(root.querySelector(".bar-chart")).not.toBeNull();
	});
});
