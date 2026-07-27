// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { shallowRef } from "vue";
import {
	ariaTooltipEntries,
	createTooltipHandler,
	emptyTooltipState,
	safeSceneColor,
	tooltipContent,
} from "../src/composables/vega-tooltip.js";

describe("Vega tooltip model", () => {
	it("normalizes accessible labels and extracts a title", () => {
		const entries = ariaTooltipEntries("series: north_region; value: 42");

		expect(entries).toEqual([
			{ label: "Series", value: "North Region" },
			{ label: "Value", value: "42" },
		]);
		expect(tooltipContent(entries)).toEqual({
			title: "North Region",
			entries: [{ label: "Value", value: "42" }],
		});
		expect(tooltipContent([{ label: "Legend Item", value: "North" }])).toEqual({
			title: "North",
			entries: [],
		});
	});

	it("allows only inert CSS color literals from scenegraph marks", () => {
		expect(safeSceneColor({ fill: "#1d4ed8" })).toBe("#1d4ed8");
		expect(safeSceneColor({ stroke: "rgba(1, 2, 3, 0.5)" })).toBe(
			"rgba(1, 2, 3, 0.5)",
		);
		expect(
			safeSceneColor({ fill: "url(https://example.test/a.svg)" }),
		).toBeNull();
		expect(safeSceneColor({ fill: "red" })).toBeNull();
		expect(safeSceneColor(null)).toBeNull();
	});

	it("positions structured pointer tooltips within the host bounds", () => {
		const host = document.createElement("div");
		Object.defineProperties(host, {
			offsetLeft: { value: 10 },
			offsetTop: { value: 20 },
		});
		host.getBoundingClientRect = () =>
			({
				left: 100,
				top: 50,
				width: 320,
				height: 180,
				right: 420,
				bottom: 230,
				x: 100,
				y: 50,
				toJSON: () => ({}),
			}) as DOMRect;
		const state = shallowRef(emptyTooltipState());
		const handler = createTooltipHandler(shallowRef(host), state);

		handler(
			{} as never,
			new MouseEvent("mousemove", { clientX: 180, clientY: 90 }),
			{ fill: "#2563eb" } as never,
			{ series: "north_region", value: 42 },
		);

		expect(state.value).toMatchObject({
			visible: true,
			anchorX: 90,
			anchorY: 60,
			title: "North Region",
			color: "#2563eb",
			entries: [{ label: "Value", value: "42" }],
		});
		handler({} as never, new MouseEvent("mousemove"), {} as never, null);
		expect(state.value.visible).toBe(false);
	});
});
