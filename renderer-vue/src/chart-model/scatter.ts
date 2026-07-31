import {
	columnLabel,
	extent,
	formatCell,
	numericValue,
} from "../format.js";
import type { Dataset, ViewIntent } from "../types.js";
import {
	axisTicks,
	chartMeasureIndexes,
	plotHeight,
	plotLeft,
	plotTop,
	plotWidth,
	type AxisTick,
} from "./shared.js";

export type ScatterPoint = {
	key: string;
	cx: string;
	cy: string;
	label: string;
	title: string;
};

export type ScatterChartModel = {
	label: string;
	xLabel: string;
	yLabel: string;
	xTicks: AxisTick[];
	yTicks: AxisTick[];
	points: ScatterPoint[];
};

export function scatterChartModel(
	dataset: Dataset,
	view: ViewIntent,
): ScatterChartModel {
	const empty: ScatterChartModel = {
		label: "",
		xLabel: "",
		yLabel: "",
		xTicks: [],
		yTicks: [],
		points: [],
	};
	const { xIndex, measure, yIndex } = chartMeasureIndexes(dataset, view);
	if (xIndex < 0 || yIndex < 0) return empty;

	const labelIndex = dataset.columns.findIndex(
		(column, index) =>
			index !== xIndex && index !== yIndex && column.type === "string",
	);
	const rawPoints = dataset.rows
		.map((row, rowIndex) => ({
			key: `${rowIndex}`,
			label: labelIndex >= 0 ? String(row[labelIndex] ?? "") : "",
			xValue: numericValue(row, xIndex),
			yValue: numericValue(row, yIndex),
		}))
		.filter(
			(
				point,
			): point is {
				key: string;
				label: string;
				xValue: number;
				yValue: number;
			} => point.xValue !== null && point.yValue !== null,
		);
	if (!rawPoints.length) return empty;

	const [minX, maxX] = extent(rawPoints.map((point) => point.xValue));
	const [minY, maxY] = extent(rawPoints.map((point) => point.yValue));
	const xColumn = dataset.columns[xIndex];
	const yColumn = dataset.columns[yIndex];
	return {
		label: `${columnLabel(dataset, measure)} by ${columnLabel(dataset, view.x)}`,
		xLabel: columnLabel(dataset, view.x),
		yLabel: columnLabel(dataset, measure),
		xTicks: axisTicks(minX, maxX, xColumn, "x"),
		yTicks: axisTicks(minY, maxY, yColumn, "y"),
		points: rawPoints.map((point) => ({
			key: point.key,
			label: point.label,
			cx: (
				plotLeft +
				((point.xValue - minX) / (maxX - minX)) * plotWidth
			).toFixed(1),
			cy: (
				plotTop +
				(1 - (point.yValue - minY) / (maxY - minY)) * plotHeight
			).toFixed(1),
			title: `${point.label ? `${point.label}: ` : ""}${
				xColumn ? formatCell(point.xValue, xColumn) : point.xValue
			} → ${yColumn ? formatCell(point.yValue, yColumn) : point.yValue}`,
		})),
	};
}
