import {
	columnIndex,
	columnLabel,
	extent,
	formatCell,
	measureKeys,
	numericValue,
} from "../format.js";
import type { Dataset, ViewIntent } from "../types.js";
import {
	axisTicks,
	plotHeight,
	plotLeft,
	plotTop,
	plotWidth,
	seriesColor,
	seriesDashArray,
	type AxisTick,
} from "./shared.js";

export type LinePoint = {
	key: string;
	cx: string;
	cy: string;
	label: string;
	title: string;
};

export type LineSeries = {
	key: string;
	label: string;
	points: string;
	color: string;
	dashArray: string;
	markers: LinePoint[];
};

export type LineChartModel = {
	key: string;
	title?: string;
	series: LineSeries[];
	xTicks: AxisTick[];
	yTicks: AxisTick[];
	showPointLabels: boolean;
};

export function lineChartModels(
	dataset: Dataset,
	view: ViewIntent,
): LineChartModel[] {
	const keys = measureKeys(dataset, view).slice(0, 3);
	if (!keys.length) return [];

	const signatures = new Set(
		keys.map((key) => {
			const column = dataset.columns[columnIndex(dataset, key)];
			return `${column?.type ?? ""}:${column?.unit ?? ""}`;
		}),
	);
	const groups = signatures.size > 1 ? keys.map((key) => [key]) : [keys];
	return groups.flatMap((group, index) => {
		const model = buildLineChartModel(dataset, view, group, index);
		if (!model) return [];
		return [
			{
				...model,
				title: groups.length > 1 ? model.series[0]?.label : undefined,
			},
		];
	});
}

function buildLineChartModel(
	dataset: Dataset,
	view: ViewIntent,
	keys: string[],
	groupIndex: number,
): LineChartModel | null {
	const allValues: number[] = [];
	for (const key of keys) {
		const index = columnIndex(dataset, key);
		for (const row of dataset.rows) {
			const value = numericValue(row, index);
			if (value !== null) allValues.push(value);
		}
	}
	if (!allValues.length) return null;

	const [minY, maxY] = extent(allValues);
	const maxPos = Math.max(1, dataset.rows.length - 1);
	const xIndex = columnIndex(dataset, view.x);
	const xColumn = dataset.columns[xIndex];
	const yColumn = dataset.columns[columnIndex(dataset, keys[0])];
	const series = keys.map((key, seriesIndex) => {
		const index = columnIndex(dataset, key);
		const column = dataset.columns[index];
		const markers = dataset.rows
			.map((row, rowIndex): LinePoint | null => {
				const value = numericValue(row, index);
				if (value === null) return null;
				const x = plotLeft + (rowIndex / maxPos) * plotWidth;
				const y = plotTop + (1 - (value - minY) / (maxY - minY)) * plotHeight;
				const valueLabel = column ? formatCell(value, column) : String(value);
				const category =
					xIndex >= 0 && xColumn
						? formatCell(row[xIndex] ?? null, xColumn)
						: `Point ${rowIndex + 1}`;
				return {
					key: `${key}-${rowIndex}`,
					cx: x.toFixed(1),
					cy: y.toFixed(1),
					label: valueLabel,
					title: `${category}: ${valueLabel}`,
				};
			})
			.filter((point): point is LinePoint => point !== null);
		return {
			key,
			label: columnLabel(dataset, key),
			points: markers.map((point) => `${point.cx},${point.cy}`).join(" "),
			color: seriesColor(groupIndex + seriesIndex),
			dashArray: seriesDashArray(groupIndex + seriesIndex),
			markers,
		};
	});

	return {
		key: `${keys.join("-")}-${groupIndex}`,
		series,
		xTicks: dataset.rows.map((row, rowIndex) => ({
			key: `x-${rowIndex}`,
			position: (plotLeft + (rowIndex / maxPos) * plotWidth).toFixed(1),
			label:
				xIndex >= 0 && xColumn
					? formatCell(row[xIndex] ?? null, xColumn)
					: String(rowIndex + 1),
		})),
		yTicks: axisTicks(minY, maxY, yColumn, "y"),
		showPointLabels: series.length === 1 && dataset.rows.length <= 8,
	};
}
