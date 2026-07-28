import type { ViewIntent } from "./types.js";

export type ResolvedViewLayout = "full" | "half";

const fullWidthChartTypes = new Set([
	"gantt",
	"bullet",
	"parallel-coordinates",
	"candlestick",
	"errorband",
	"trail",
	"layer",
	"facet",
	"concat",
	"repeat",
]);

export function resolveViewLayout(
	view: ViewIntent,
	views: readonly ViewIntent[],
): ResolvedViewLayout {
	if (view.layout === "full") return "full";
	if (view.layout === "half") return "half";
	if (view.intent === "precise_records") return "full";
	if (view.intent === "chart" && fullWidthChartTypes.has(view.chart ?? "")) {
		return "full";
	}
	const chartViews = views.filter(
		(candidate) => candidate.intent !== "precise_records",
	);
	const useSplitLayout =
		chartViews.length > 1 &&
		!chartViews.some((candidate) => candidate.intent === "trend");
	return useSplitLayout ? "half" : "full";
}
