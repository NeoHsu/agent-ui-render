import {
	columnIndex,
	columnLabel,
	formatCell,
	measureKeys,
	numericValue,
} from "../format.js";
import type { Dataset, ViewIntent } from "../types.js";

export const seriesColors = [
	"var(--agent-series-1)",
	"var(--agent-series-2)",
	"var(--agent-series-3)",
	"var(--agent-series-4)",
	"var(--agent-series-5)",
	"var(--agent-series-6)",
];

export const pieRadius = 92;
export const pieCircumference = 2 * Math.PI * pieRadius;

// SVG plot geometry shared by line, scatter, and vertical bar charts.
export const plotLeft = 72;
export const plotTop = 32;
export const plotWidth = 644;
export const plotHeight = 190;
const tickCount = 5;

export type AxisTick = {
	key: string;
	position: string;
	label: string;
};

export type ChartLegendItem = {
	key: string;
	label: string;
	color: string;
};

export function chartAriaLabel(view: ViewIntent): string {
	return `${view.title || view.intent} chart for ${view.data}`;
}

export function chartMeasureIndexes(
	dataset: Dataset,
	view: ViewIntent,
): { xIndex: number; measure: string | undefined; yIndex: number } {
	const xIndex = columnIndex(dataset, view.x);
	const measure = measureKeys(dataset, view)[0];
	return { xIndex, measure, yIndex: columnIndex(dataset, measure) };
}

export function numericValuesForKeys(
	dataset: Dataset,
	keys: string[],
): number[] {
	return keys.flatMap((key) => {
		const index = columnIndex(dataset, key);
		return dataset.rows
			.map((row) => numericValue(row, index))
			.filter((value): value is number => value !== null);
	});
}

export function seriesMaximum(
	dataset: Dataset,
	key: string,
	globalMaximum: number,
	sharedScale: boolean,
): number {
	if (sharedScale) return globalMaximum;
	const index = columnIndex(dataset, key);
	const maximum = Math.max(
		...dataset.rows.map((row) => numericValue(row, index) ?? 0),
	);
	return maximum > 0 ? maximum : 1;
}

export function chartLegend(
	dataset: Dataset,
	keys: string[],
): ChartLegendItem[] {
	return keys.map((key, index) => ({
		key,
		label: columnLabel(dataset, key),
		color: seriesColor(index),
	}));
}

export function canFitBarLabel(widthPercent: number, label: string): boolean {
	return widthPercent >= Math.max(12, label.length * 1.55);
}

export function axisTicks(
	min: number,
	max: number,
	column: Dataset["columns"][number] | undefined,
	axis: "x" | "y",
): AxisTick[] {
	return Array.from({ length: tickCount }, (_, index) => {
		const ratio = index / (tickCount - 1);
		const value = min + ratio * (max - min);
		const position =
			axis === "x"
				? plotLeft + ratio * plotWidth
				: plotTop + (1 - ratio) * plotHeight;
		return {
			key: `${axis}-${index}`,
			position: position.toFixed(1),
			label: column ? formatCell(value, column) : value.toFixed(1),
		};
	});
}

export function seriesColor(index: number): string {
	return seriesColors[index % seriesColors.length] ?? "var(--agent-series-1)";
}

export function seriesDashArray(index: number): string {
	const patterns = ["", "10 6", "3 5", "12 4 3 4", "7 4"];
	return patterns[index % patterns.length] ?? "";
}

export function formatSharePercent(value: number): string {
	const percent = value * 100;
	return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(1)}%`;
}
