import {
	columnIndex,
	columnLabel,
	formatCell,
	measureKeys,
	numericValue,
} from "../format.js";
import type { Dataset, ViewIntent } from "../types.js";
import {
	axisTicks,
	canFitBarLabel,
	chartLegend,
	numericValuesForKeys,
	plotHeight,
	plotLeft,
	plotTop,
	plotWidth,
	seriesColor,
	seriesMaximum,
	type AxisTick,
	type ChartLegendItem,
} from "./shared.js";

export type BarSeries = ChartLegendItem & {
	value: string;
	width: string;
	labelPlacement: "inside" | "outside";
};

export type BarGroup = {
	key: string;
	label: string;
	series: BarSeries[];
};

export type BarChartModel = {
	groups: BarGroup[];
	legend: ChartLegendItem[];
	axisStart: string;
	axisEnd: string;
	sharedScale: boolean;
};

export function barChartModel(
	dataset: Dataset,
	view: ViewIntent,
): BarChartModel {
	const empty: BarChartModel = {
		groups: [],
		legend: [],
		axisStart: "0",
		axisEnd: "",
		sharedScale: true,
	};
	const xIndex = columnIndex(dataset, view.x);
	const keys = measureKeys(dataset, view).slice(0, 3);
	if (!keys.length) return empty;

	const columns = keys.map((key) => dataset.columns[columnIndex(dataset, key)]);
	const signatures = new Set(
		columns.map((column) => `${column?.type ?? ""}:${column?.unit ?? ""}`),
	);
	const globalValues = numericValuesForKeys(dataset, keys);
	if (!globalValues.length) return empty;

	const largestValue = Math.max(...globalValues);
	const globalMax = largestValue > 0 ? largestValue : 1;
	const sharedScale = signatures.size === 1;
	const maxima = keys.map((key) =>
		seriesMaximum(dataset, key, globalMax, sharedScale),
	);
	const legend = chartLegend(dataset, keys);
	const context = { dataset, keys, maxima, legend };
	return {
		groups: horizontalBarGroups(context, xIndex),
		legend,
		axisStart: formatAxisValue(0, columns[0]),
		axisEnd: sharedScale
			? formatAxisValue(globalMax, columns[0])
			: "Per-series scale",
		sharedScale,
	};
}

type HorizontalBarContext = {
	dataset: Dataset;
	keys: string[];
	maxima: number[];
	legend: ChartLegendItem[];
};

function horizontalBarGroups(
	context: HorizontalBarContext,
	xIndex: number,
): BarGroup[] {
	return context.dataset.rows.map((row, rowIndex) => ({
		key: `${rowIndex}`,
		label: xIndex >= 0 ? String(row[xIndex] ?? "") : "",
		series: horizontalBarSeries(context, row),
	}));
}

function horizontalBarSeries(
	context: HorizontalBarContext,
	row: Dataset["rows"][number],
): BarSeries[] {
	return context.keys.map((key, seriesIndex) => {
		const index = columnIndex(context.dataset, key);
		const column = context.dataset.columns[index];
		const value = Math.max(0, numericValue(row, index) ?? 0);
		const width = Math.max(
			2,
			(value / (context.maxima[seriesIndex] ?? 1)) * 100,
		);
		const renderedValue = column ? formatCell(value, column) : String(value);
		const legendItem = context.legend[seriesIndex] ?? {
			key,
			label: columnLabel(context.dataset, key),
			color: seriesColor(seriesIndex),
		};
		return {
			...legendItem,
			value: renderedValue,
			width: `${width.toFixed(1)}%`,
			labelPlacement: canFitBarLabel(width, renderedValue)
				? "inside"
				: "outside",
		};
	});
}

function formatAxisValue(
	value: number,
	column: Dataset["columns"][number] | undefined,
): string {
	return column ? formatCell(value, column) : String(value);
}

export type VerticalBar = {
	key: string;
	label: string;
	value: string;
	color: string;
	x: string;
	y: string;
	width: string;
	height: string;
	labelX: string;
	labelY: string;
};

export type VerticalBarGroup = {
	key: string;
	label: string;
	labelX: string;
	bars: VerticalBar[];
};

export type VerticalBarChartModel = {
	groups: VerticalBarGroup[];
	legend: ChartLegendItem[];
	yTicks: AxisTick[];
};

export function verticalBarChartModel(
	dataset: Dataset,
	view: ViewIntent,
): VerticalBarChartModel {
	const empty: VerticalBarChartModel = { groups: [], legend: [], yTicks: [] };
	const xIndex = columnIndex(dataset, view.x);
	const keys = measureKeys(dataset, view).slice(0, 3);
	if (xIndex < 0 || !keys.length || !dataset.rows.length) return empty;
	const values = numericValuesForKeys(dataset, keys).map((value) =>
		Math.max(0, value),
	);
	const maximum = Math.max(...values, 0);
	if (maximum <= 0) return empty;

	const chartMaximum = maximum * 1.18;
	const groupStep = plotWidth / dataset.rows.length;
	const clusterWidth = Math.min(groupStep * 0.7, 118);
	const gap = keys.length > 1 ? 4 : 0;
	const barWidth = (clusterWidth - gap * (keys.length - 1)) / keys.length;
	const xColumn = dataset.columns[xIndex];
	const valueColumn = dataset.columns[columnIndex(dataset, keys[0])];
	const legend = chartLegend(dataset, keys);
	return {
		groups: dataset.rows.map((row, rowIndex) => {
			const center = plotLeft + groupStep * (rowIndex + 0.5);
			const start = center - clusterWidth / 2;
			return {
				key: `${rowIndex}`,
				label: xColumn
					? formatCell(row[xIndex] ?? null, xColumn)
					: String(row[xIndex] ?? ""),
				labelX: center.toFixed(1),
				bars: keys.map((key, seriesIndex) => {
					const index = columnIndex(dataset, key);
					const column = dataset.columns[index];
					const value = Math.max(0, numericValue(row, index) ?? 0);
					const height = (value / chartMaximum) * plotHeight;
					const y = plotTop + plotHeight - height;
					const x = start + seriesIndex * (barWidth + gap);
					return {
						key,
						label: columnLabel(dataset, key),
						value: column ? formatCell(value, column) : String(value),
						color: seriesColor(seriesIndex),
						x: x.toFixed(1),
						y: y.toFixed(1),
						width: Math.max(2, barWidth).toFixed(1),
						height: Math.max(0, height).toFixed(1),
						labelX: (x + barWidth / 2).toFixed(1),
						labelY: Math.max(plotTop + 9, y - 6).toFixed(1),
					};
				}),
			};
		}),
		legend,
		yTicks: axisTicks(0, chartMaximum, valueColumn, "y"),
	};
}
