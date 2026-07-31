import { afterEach, describe, expect, it, vi } from "vitest";
import { shallowRef } from "vue";
import { installKeyboardInteractions } from "../src/composables/vega-keyboard.js";
import type { VegaTooltipState } from "../src/composables/vega-tooltip.js";

const svgNamespace = "http://www.w3.org/2000/svg";

function svgElement<K extends keyof SVGElementTagNameMap>(
	name: K,
): SVGElementTagNameMap[K] {
	return document.createElementNS(svgNamespace, name);
}

function rect(
	left: number,
	top: number,
	width: number,
	height: number,
): DOMRect {
	return {
		left,
		top,
		width,
		height,
		right: left + width,
		bottom: top + height,
		x: left,
		y: top,
		toJSON: () => ({}),
	};
}

function buildChart(): {
	host: HTMLElement;
	marks: SVGGraphicsElement[];
	legendMark: SVGGraphicsElement;
	decorative: SVGGElement;
} {
	const host = document.createElement("div");
	Object.defineProperties(host, {
		offsetLeft: { value: 4 },
		offsetTop: { value: 6 },
	});
	host.getBoundingClientRect = vi.fn(() => rect(10, 20, 500, 300));
	const svg = svgElement("svg");
	const markGroup = svgElement("g");
	markGroup.classList.add("role-mark");
	const marks = ["Period: Q1; Revenue: 100", "Period: Q2; Revenue: 120"].map(
		(label, index) => {
			const mark = svgElement("path");
			mark.setAttribute("role", "graphics-symbol");
			mark.setAttribute("aria-label", label);
			mark.setAttribute("fill", index === 0 ? "#2563eb" : "#0891b2");
			mark.getBoundingClientRect = vi.fn(() =>
				rect(40 + index * 30, 60, 12, 12),
			);
			markGroup.append(mark);
			return mark;
		},
	);
	const legendSymbols = svgElement("g");
	legendSymbols.classList.add("role-legend-symbol");
	const legendMark = svgElement("path");
	legendSymbols.append(legendMark);
	const legendLabels = svgElement("g");
	legendLabels.classList.add("role-legend-label");
	const legendLabel = svgElement("text");
	legendLabel.textContent = "Revenue";
	legendLabels.append(legendLabel);
	const decorative = svgElement("g");
	decorative.classList.add("role-mark");
	decorative.setAttribute("role", "graphics-symbol");
	svg.append(markGroup, legendSymbols, legendLabels, decorative);
	host.append(svg);
	document.body.append(host);
	return { host, marks, legendMark, decorative };
}

function tooltipState(): VegaTooltipState {
	return {
		visible: false,
		x: 0,
		y: 0,
		anchorX: 0,
		anchorY: 0,
		title: "",
		color: null,
		entries: [],
	};
}

afterEach(() => {
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

describe("Vega keyboard interactions", () => {
	it("enriches marks, supports roving focus and cleans up listeners", () => {
		const { host, marks, legendMark, decorative } = buildChart();
		const tooltip = shallowRef(tooltipState());
		const clicked = vi.fn();
		marks[1]?.addEventListener("click", clicked);

		const remove = installKeyboardInteractions(host, tooltip);
		expect(host.getAttribute("tabindex")).toBe("-1");
		expect(marks.map((mark) => mark.getAttribute("tabindex"))).toEqual([
			"0",
			"-1",
		]);
		expect(legendMark.getAttribute("role")).toBe("graphics-symbol");
		expect(legendMark.getAttribute("aria-label")).toBe("Legend item: Revenue");
		expect(decorative.getAttribute("aria-hidden")).toBe("true");

		marks[0]?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
		);
		expect(marks[1]?.getAttribute("tabindex")).toBe("0");
		marks[1]?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
		);
		expect(clicked).toHaveBeenCalledTimes(1);
		marks[1]?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		expect(tooltip.value.visible).toBe(true);
		expect(tooltip.value.entries.length).toBeGreaterThan(0);
		expect(tooltip.value.color).toBe("#0891b2");

		host.dispatchEvent(
			new FocusEvent("focusout", { bubbles: true, relatedTarget: document.body }),
		);
		expect(tooltip.value.visible).toBe(false);
		remove();
		expect(host.getAttribute("tabindex")).toBe("0");
	});

	it("is a no-op when a chart has no interactive marks", () => {
		const host = document.createElement("div");
		const tooltip = shallowRef(tooltipState());
		const remove = installKeyboardInteractions(host, tooltip);
		remove();
		expect(host.hasAttribute("tabindex")).toBe(false);
	});
});
