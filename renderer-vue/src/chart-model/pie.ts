import {
	formatCell,
	numericValue,
} from "../format.js";
import type { Dataset, ViewIntent } from "../types.js";
import {
	chartMeasureIndexes,
	formatSharePercent,
	pieCircumference,
	seriesColor,
} from "./shared.js";

export type PieSlice = {
	key: string;
	label: string;
	value: number;
	color: string;
	dashArray: string;
	dashOffset: string;
	valueText: string;
	percentText: string;
};

export type PieChartModel = {
	totalLabel: string;
	slices: PieSlice[];
};

export function pieChartModel(
	dataset: Dataset,
	view: ViewIntent,
): PieChartModel {
	const empty: PieChartModel = { slices: [], totalLabel: "—" };
	if (view.intent !== "composition") return empty;
	const { xIndex, yIndex } = chartMeasureIndexes(dataset, view);
	if (xIndex < 0 || yIndex < 0) return empty;

	const measureColumn = dataset.columns[yIndex];
	const rawSlices = dataset.rows
		.map((row, rowIndex) => ({
			key: `${rowIndex}`,
			label: String(row[xIndex] ?? ""),
			value: numericValue(row, yIndex) ?? 0,
		}))
		.filter((item) => item.value > 0);
	const total = rawSlices.reduce((sum, item) => sum + item.value, 0);
	if (total <= 0) return empty;

	let offset = 0;
	const slices = rawSlices.map((item, index) => {
		const length = (item.value / total) * pieCircumference;
		const dashOffset = -offset;
		offset += length;
		return {
			...item,
			color: seriesColor(index),
			dashArray: `${length.toFixed(2)} ${pieCircumference.toFixed(2)}`,
			dashOffset: dashOffset.toFixed(2),
			valueText: measureColumn
				? formatCell(item.value, measureColumn)
				: String(item.value),
			percentText: formatSharePercent(item.value / total),
		};
	});

	return {
		slices,
		totalLabel: measureColumn
			? formatCell(total, measureColumn)
			: String(total),
	};
}
