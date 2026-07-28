import { afterEach, describe, expect, it, vi } from "vitest";
import { type App, createApp, h } from "vue";

const vegaView = vi.hoisted(() => ({
	useVegaLiteView: vi.fn(),
}));

vi.mock("../src/composables/useVegaLiteView.js", async () => {
	const { shallowRef } = await import("vue");
	vegaView.useVegaLiteView.mockImplementation(() => ({
		error: shallowRef<string | null>(null),
		interactionActive: shallowRef(false),
		tooltip: shallowRef({
			visible: false,
			anchorX: 0,
			anchorY: 0,
			title: "",
			entries: [],
		}),
		resetInteraction: vi.fn(),
		zoomBy: vi.fn(),
	}));
	return { useVegaLiteView: vegaView.useVegaLiteView };
});

import VegaLiteChart from "../src/components/charts/VegaLiteChart.vue";

const activeApps: App[] = [];
const observers: Array<{
	observe: ReturnType<typeof vi.fn>;
	disconnect: ReturnType<typeof vi.fn>;
}> = [];

class ResizeObserverMock {
	observe = vi.fn();
	disconnect = vi.fn();
	unobserve = vi.fn();

	constructor(_callback: ResizeObserverCallback) {
		observers.push(this);
	}
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
	observers.splice(0);
	vegaView.useVegaLiteView.mockClear();
	vi.unstubAllGlobals();
});

describe("VegaLiteChart", () => {
	it("disconnects its resize observer when an active panel unmounts", () => {
		vi.stubGlobal("ResizeObserver", ResizeObserverMock);
		const host = document.createElement("div");
		document.body.append(host);
		const app = createApp({
			render: () =>
				h(VegaLiteChart, {
					spec: { mark: "line" },
					datasetIds: [],
					datasets: {},
					chartLabel: "Trend",
					chartType: "line",
					theme: "report-light",
				}),
		});
		activeApps.push(app);
		app.mount(host);
		expect(observers).toHaveLength(1);
		expect(observers[0]?.observe).toHaveBeenCalledTimes(1);

		activeApps.pop();
		app.unmount();
		expect(observers[0]?.disconnect).toHaveBeenCalledTimes(1);
	});
});
