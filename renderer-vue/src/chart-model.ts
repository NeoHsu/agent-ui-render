// Stable public facade for chart view-model computation. Each chart family owns
// its geometry while components continue importing from this single module.
export {
	barChartModel,
	verticalBarChartModel,
	type BarChartModel,
	type BarGroup,
	type BarSeries,
	type VerticalBar,
	type VerticalBarChartModel,
	type VerticalBarGroup,
} from "./chart-model/bar.js";
export {
	lineChartModels,
	type LineChartModel,
	type LinePoint,
	type LineSeries,
} from "./chart-model/line.js";
export {
	pieChartModel,
	type PieChartModel,
	type PieSlice,
} from "./chart-model/pie.js";
export {
	scatterChartModel,
	type ScatterChartModel,
	type ScatterPoint,
} from "./chart-model/scatter.js";
export {
	chartAriaLabel,
	pieCircumference,
	pieRadius,
	seriesColors,
	type AxisTick,
	type ChartLegendItem,
} from "./chart-model/shared.js";
