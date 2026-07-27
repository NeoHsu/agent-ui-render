import type { ShallowRef } from "vue";
import {
	ariaTooltipEntries,
	safeSceneColor,
	tooltipContent,
	type VegaTooltipState,
} from "./vega-tooltip.js";

function enrichLegendMarks(element: HTMLElement): void {
	const legendMarks = Array.from(
		element.querySelectorAll<SVGGraphicsElement>("g.role-legend-symbol > *"),
	);
	const legendLabels = Array.from(
		element.querySelectorAll<SVGGraphicsElement>("g.role-legend-label > *"),
	);
	legendMarks.forEach((mark, index) => {
		mark.setAttribute("role", "graphics-symbol");
		mark.setAttribute(
			"aria-label",
			`Legend item: ${legendLabels[index]?.textContent?.trim() || index + 1}`,
		);
	});
}

function setRovingMark(marks: SVGGraphicsElement[], index: number): void {
	const boundedIndex = Math.max(0, Math.min(index, marks.length - 1));
	marks.forEach((mark, markIndex) => {
		mark.setAttribute("tabindex", markIndex === boundedIndex ? "0" : "-1");
	});
	marks[boundedIndex]?.focus();
}

function handleMarkKeyDown(
	event: KeyboardEvent,
	marks: SVGGraphicsElement[],
): void {
	const index = marks.indexOf(event.target as SVGGraphicsElement);
	if (index < 0) return;
	const nextIndex = keyboardDestination(event, index, marks.length);
	if (nextIndex !== null) {
		event.preventDefault();
		setRovingMark(marks, nextIndex);
		return;
	}
	if (event.key === "Enter" || event.key === " ") {
		event.preventDefault();
		marks[index]?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
	}
}

function keyboardDestination(
	event: KeyboardEvent,
	index: number,
	length: number,
): number | null {
	if (event.key === "ArrowRight" || event.key === "ArrowDown") {
		return (index + 1) % length;
	}
	if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
		return (index - 1 + length) % length;
	}
	if (event.key === "Home") return 0;
	if (event.key === "End") return length - 1;
	return null;
}

function showFocusedMark(
	event: FocusEvent,
	element: HTMLElement,
	marks: SVGGraphicsElement[],
	tooltip: ShallowRef<VegaTooltipState>,
): void {
	const mark = event.target as SVGGraphicsElement;
	const index = marks.indexOf(mark);
	if (index < 0) return;
	marks.forEach((item, itemIndex) => {
		item.setAttribute("tabindex", itemIndex === index ? "0" : "-1");
	});
	const label = mark.getAttribute("aria-label");
	if (!label) return;
	const hostBounds = element.getBoundingClientRect();
	const markBounds = mark.getBoundingClientRect();
	const anchorX = markBounds.left - hostBounds.left + markBounds.width / 2;
	const anchorY = markBounds.top - hostBounds.top + markBounds.height / 2;
	const content = tooltipContent(ariaTooltipEntries(label));
	tooltip.value = {
		visible: true,
		x:
			element.offsetLeft +
			Math.min(
				Math.max(12, markBounds.right - hostBounds.left + 12),
				Math.max(12, hostBounds.width - 260),
			),
		y: element.offsetTop + Math.max(12, markBounds.top - hostBounds.top),
		anchorX: element.offsetLeft + anchorX,
		anchorY: element.offsetTop + anchorY,
		title: content.title,
		color: safeSceneColor({
			fill: mark.getAttribute("fill"),
			stroke: mark.getAttribute("stroke"),
		}),
		entries: content.entries,
	};
}

function hideDecorativeMarkContainers(element: HTMLElement): void {
	Array.from(
		element.querySelectorAll<SVGGElement>(
			'g.role-mark[role="graphics-symbol"]:not([aria-label])',
		),
	)
		.filter((container) => !container.querySelector("[aria-label], [tabindex]"))
		.forEach((container) => {
			container.setAttribute("aria-hidden", "true");
		});
}

export function installKeyboardInteractions(
	element: HTMLElement,
	tooltip: ShallowRef<VegaTooltipState>,
): () => void {
	enrichLegendMarks(element);
	hideDecorativeMarkContainers(element);
	const marks = Array.from(
		element.querySelectorAll<SVGGraphicsElement>(
			'g.role-mark > [role="graphics-symbol"], g.role-legend-symbol > [role="graphics-symbol"]',
		),
	);
	if (marks.length === 0) return () => undefined;
	element.setAttribute("tabindex", "-1");
	marks.forEach((mark, index) => {
		mark.setAttribute("tabindex", index === 0 ? "0" : "-1");
	});
	const onKeyDown = (event: KeyboardEvent): void =>
		handleMarkKeyDown(event, marks);
	const onFocusIn = (event: FocusEvent): void =>
		showFocusedMark(event, element, marks, tooltip);
	const onFocusOut = (event: FocusEvent): void => {
		if (!marks.includes(event.relatedTarget as SVGGraphicsElement)) {
			tooltip.value = { ...tooltip.value, visible: false };
		}
	};
	element.addEventListener("keydown", onKeyDown);
	element.addEventListener("focusin", onFocusIn);
	element.addEventListener("focusout", onFocusOut);
	return () => {
		element.removeEventListener("keydown", onKeyDown);
		element.removeEventListener("focusin", onFocusIn);
		element.removeEventListener("focusout", onFocusOut);
		element.setAttribute("tabindex", "0");
	};
}
