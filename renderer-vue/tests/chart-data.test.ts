import { describe, expect, it } from "vitest";
import {
	attachDatasets,
	chartInteraction,
	datasetRows,
	sizeVegaSpec,
} from "../src/chart-data.js";
import type { Dataset, VegaLiteSpec } from "../src/types.js";

const dataset: Dataset = {
	columns: [
		{ key: "category", label: "Category", type: "string" },
		{ key: "value", label: "Value", type: "number" },
	],
	rows: [
		["A", 10],
		["B"],
	],
};

describe("chart data", () => {
	it("maps positional rows to named Vega data and fills missing cells", () => {
		expect(datasetRows(dataset)).toEqual([
			{ category: "A", value: 10 },
			{ category: "B", value: null },
		]);
	});

	it("attaches only requested datasets without mutating the source spec", () => {
		const source = { mark: "bar" };
		const attached = attachDatasets(source, ["report", "missing"], {
			report: dataset,
		});
		expect(attached).toEqual({
			mark: "bar",
			datasets: { report: datasetRows(dataset) },
		});
		expect(source).toEqual({ mark: "bar" });
	});

	it("detects nested governed interaction declarations", () => {
		expect(chartInteraction(null)).toBeNull();
		expect(chartInteraction([{ name: "unknown" }, { name: "agent_brush" }])).toEqual({
			mode: "brush",
			label: "Drag to select",
			resettable: true,
		});
		expect(chartInteraction({ params: { select: { name: "agent_select" } } })).toEqual({
			mode: "click",
			label: "Select a mark",
			resettable: true,
		});
		expect(chartInteraction({ name: "agent_hover" })?.resettable).toBe(false);
		expect(chartInteraction({ name: "agent_zoom" })?.mode).toBe("zoom");
		expect(chartInteraction({ name: "agent_legend" })?.mode).toBe("legend");
	});

	it("sizes single, concatenated, facet, and repeat specifications", () => {
		const source: VegaLiteSpec = { title: "Host title", mark: "arc" };
		const circular = sizeVegaSpec(source, "pie", 600);
		expect(circular).toMatchObject({
			width: 480,
			height: 340,
			autosize: { type: "fit", contains: "padding", resize: true },
		});
		expect(circular).not.toHaveProperty("title");
		expect(source).toHaveProperty("title", "Host title");

		expect(sizeVegaSpec({ mark: "line" }, "parallel-coordinates", 500)).toMatchObject({
			width: 492,
			height: 360,
		});

		const horizontal = sizeVegaSpec(
			{ hconcat: [{ mark: "bar" }, { mark: "line" }] },
			"concat",
			700,
		);
		expect(horizontal.hconcat).toEqual([
			expect.objectContaining({ width: 332, height: 300 }),
			expect.objectContaining({ width: 332, height: 300 }),
		]);
		const vertical = sizeVegaSpec(
			{ vconcat: [{ mark: "bar" }] },
			"concat",
			500,
		);
		expect(vertical.vconcat).toEqual([
			expect.objectContaining({ width: 492, height: 300 }),
		]);

		const facet = sizeVegaSpec(
			{ facet: { column: { field: "category" } }, spec: { mark: "bar" } },
			"facet",
			900,
		);
		expect(facet.spec).toEqual(expect.objectContaining({ width: 300, height: 260 }));
		const rowFacet = sizeVegaSpec(
			{ facet: { row: { field: "category" } }, spec: { mark: "bar" } },
			"facet",
			900,
		);
		expect(rowFacet.spec).toEqual(expect.objectContaining({ width: 772, height: 260 }));

		const repeated = sizeVegaSpec(
			{ repeat: ["a", "b", "c"], spec: { mark: "point" } },
			"repeat",
			900,
		);
		expect(repeated.spec).toEqual(expect.objectContaining({ width: 281, height: 260 }));
		const objectRepeat = sizeVegaSpec(
			{ repeat: { column: ["a", "b"] }, spec: { mark: "point" } },
			"repeat",
			500,
		);
		expect(objectRepeat.spec).toEqual(expect.objectContaining({ width: 234, height: 260 }));
	});
});
