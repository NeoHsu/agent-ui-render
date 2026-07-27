import {
	type Loader,
	parse,
	type TooltipHandler,
	type Spec as VegaSpec,
	View,
} from "vega";
import { compile, type TopLevelSpec } from "vega-lite";
import { vegaTheme } from "../vega-theme.js";

const rejectingLoader: Loader = {
	load: async (uri) =>
		Promise.reject(new Error(`External Vega resource blocked: ${uri}`)),
	sanitize: async (uri) =>
		Promise.reject(new Error(`External Vega link blocked: ${uri}`)),
	http: async (uri) =>
		Promise.reject(new Error(`External Vega HTTP request blocked: ${uri}`)),
	file: async (filename) =>
		Promise.reject(new Error(`External Vega file blocked: ${filename}`)),
};

const persistentInteractionSignals = new Set([
	"agent_select",
	"agent_brush",
	"agent_zoom",
	"agent_legend",
]);

function interactionSignalNames(spec: VegaSpec): string[] {
	const signals =
		(spec as { signals?: Array<{ name?: unknown }> }).signals ?? [];
	return signals
		.map((signal) => signal.name)
		.filter(
			(name): name is string =>
				typeof name === "string" && persistentInteractionSignals.has(name),
		);
}

function interactionValueIsActive(value: unknown): boolean {
	if (value === null || value === undefined) return false;
	if (Array.isArray(value)) return value.length > 0;
	if (typeof value !== "object") return Boolean(value);
	return Object.values(value).some((item) =>
		Array.isArray(item)
			? item.length > 0 && item[0] !== item[1]
			: item !== null && item !== undefined,
	);
}

export function compileTrustedSpec(
	spec: TopLevelSpec,
	element: HTMLElement,
): VegaSpec {
	return compile(spec, { config: vegaTheme(element) }).spec as VegaSpec;
}

export function createTrustedView(
	compiled: VegaSpec,
	element: HTMLElement,
	tooltip: TooltipHandler,
	onInteraction: (active: boolean) => void,
): View {
	const view = new View(parse(compiled), {
		renderer: "svg",
		loader: rejectingLoader,
		hover: true,
		tooltip,
	}).initialize(element);
	for (const name of interactionSignalNames(compiled)) {
		view.addSignalListener(name, (_signal, value) => {
			onInteraction(interactionValueIsActive(value));
		});
	}
	return view;
}

function centeredZoomRange(
	value: unknown,
	size: number,
	factor: number,
): [number, number] {
	const range =
		Array.isArray(value) &&
		value.length === 2 &&
		typeof value[0] === "number" &&
		typeof value[1] === "number" &&
		value[0] !== value[1]
			? [value[0], value[1]]
			: [0, size];
	const center = (range[0] + range[1]) / 2;
	const span = Math.min(size, Math.max(8, (range[1] - range[0]) * factor));
	const start = Math.max(0, Math.min(size - span, center - span / 2));
	return [start, start + span];
}

export async function zoomView(view: View, factor: number): Promise<void> {
	if (!Number.isFinite(factor) || factor <= 0) return;
	const width = Number(view.signal("width"));
	const height = Number(view.signal("height"));
	if (!(width > 0 && height > 0)) return;
	view.signal(
		"agent_zoom_x",
		centeredZoomRange(view.signal("agent_zoom_x"), width, factor),
	);
	view.signal(
		"agent_zoom_y",
		centeredZoomRange(view.signal("agent_zoom_y"), height, factor),
	);
	await view.runAsync();
}
