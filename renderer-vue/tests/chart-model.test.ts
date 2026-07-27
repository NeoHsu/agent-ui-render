import { describe, expect, it } from "vitest";
import { lineChartModels } from "../src/chart-model.js";
import type { Dataset, ViewIntent } from "../src/types.js";

const dataset: Dataset = {
	columns: [
		{ key: "period", label: "Period", type: "string" },
		{ key: "revenue", label: "Revenue", type: "number" },
		{ key: "profit", label: "Profit", type: "number" },
	],
	rows: [
		["Q1", 100, 20],
		["Q2", 120, 30],
		["Q3", 140, 35],
	],
};

const view: ViewIntent = {
	intent: "trend",
	data: "financials",
	x: "period",
	measures: ["revenue", "profit"],
};

describe("line chart model", () => {
	it("differentiates series with color and line pattern", () => {
		const [model] = lineChartModels(dataset, view);
		expect(
			model?.series.map(({ color, dashArray }) => ({ color, dashArray })),
		).toEqual([
			{ color: "var(--agent-series-1)", dashArray: "" },
			{ color: "var(--agent-series-2)", dashArray: "10 6" },
		]);
	});
});
