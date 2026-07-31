import { beforeEach, describe, expect, it, vi } from "vitest";

type SignalListener = (name: string, value: unknown) => void;
type LoaderMock = {
	load: (uri: string) => Promise<never>;
	sanitize: (uri: string) => Promise<never>;
	http: (uri: string) => Promise<never>;
	file: (filename: string) => Promise<never>;
};
type MockView = {
	listeners: Map<string, SignalListener>;
	signals: Map<string, unknown>;
	runAsync: ReturnType<typeof vi.fn>;
	initializedWith?: HTMLElement;
	options: { loader: LoaderMock };
};

const runtime = vi.hoisted(() => ({
	compile: vi.fn((spec: unknown, options: unknown) => ({
		spec: { source: spec, options },
	})),
	parse: vi.fn((spec: unknown) => ({ parsed: spec })),
	views: [] as MockView[],
}));

vi.mock("vega-lite", () => ({ compile: runtime.compile }));
vi.mock("vega", () => {
	const missingSignalValue = Symbol("missing signal value");
	class View {
		readonly listeners = new Map<string, SignalListener>();
		readonly signals = new Map<string, unknown>();
		readonly runAsync = vi.fn(async () => undefined);
		initializedWith?: HTMLElement;

		constructor(
			readonly parsed: unknown,
			readonly options: { loader: LoaderMock },
		) {
			runtime.views.push(this);
		}

		initialize(element: HTMLElement): this {
			this.initializedWith = element;
			return this;
		}

		addSignalListener(name: string, listener: SignalListener): this {
			this.listeners.set(name, listener);
			return this;
		}

		signal(
			name: string,
			value: unknown | typeof missingSignalValue = missingSignalValue,
		): unknown {
			if (value === missingSignalValue) return this.signals.get(name);
			this.signals.set(name, value);
			return this;
		}
	}
	return { parse: runtime.parse, View };
});

import {
	compileTrustedSpec,
	createTrustedView,
	zoomView,
} from "../src/composables/vega-runtime.js";

beforeEach(() => {
	runtime.compile.mockClear();
	runtime.parse.mockClear();
	runtime.views.splice(0);
});

describe("trusted Vega runtime", () => {
	it("compiles with host theme tokens and never loads external resources", async () => {
		const element = document.createElement("div");
		element.style.setProperty("--agent-primary", "#123456");
		const spec = { data: { values: [] }, mark: "bar" as const };
		const compiled = compileTrustedSpec(spec, element);
		expect(compiled).toMatchObject({ source: spec });
		expect(runtime.compile).toHaveBeenCalledWith(
			spec,
			expect.objectContaining({
				config: expect.objectContaining({
					selection: expect.objectContaining({ interval: expect.any(Object) }),
				}),
			}),
		);

		const interactions: boolean[] = [];
		const view = createTrustedView(
			{
				signals: [
					{ name: "agent_select" },
					{ name: "agent_brush" },
					{ name: "ignored" },
				],
			},
			element,
			vi.fn(),
			(active) => interactions.push(active),
		) as unknown as MockView;
		expect(view.initializedWith).toBe(element);
		expect(runtime.parse).toHaveBeenCalledTimes(1);
		expect([...view.listeners]).toHaveLength(2);

		const select = view.listeners.get("agent_select");
		const brush = view.listeners.get("agent_brush");
		select?.("agent_select", null);
		select?.("agent_select", ["row"]);
		select?.("agent_select", false);
		brush?.("agent_brush", { x: [5, 5] });
		brush?.("agent_brush", { x: [5, 8] });
		expect(interactions).toEqual([false, true, false, false, true]);

		await expect(view.options.loader.load("https://example.test/data")).rejects.toThrow(
			"External Vega resource blocked",
		);
		await expect(
			view.options.loader.sanitize("https://example.test/link"),
		).rejects.toThrow("External Vega link blocked");
		await expect(view.options.loader.http("https://example.test/api")).rejects.toThrow(
			"External Vega HTTP request blocked",
		);
		await expect(view.options.loader.file("/tmp/data.json")).rejects.toThrow(
			"External Vega file blocked",
		);
	});

	it("zooms bounded ranges and ignores invalid requests", async () => {
		const signals = new Map<string, unknown>([
			["width", 100],
			["height", 80],
			["agent_zoom_x", null],
			["agent_zoom_y", [20, 60]],
		]);
		const runAsync = vi.fn(async () => undefined);
		const signal = vi.fn((name: string, ...values: unknown[]) => {
			if (values.length > 0) {
				signals.set(name, values[0]);
				return undefined;
			}
			return signals.get(name);
		});
		const view = { signal, runAsync };

		await zoomView(view as never, 0.5);
		expect(signals.get("agent_zoom_x")).toEqual([25, 75]);
		expect(signals.get("agent_zoom_y")).toEqual([30, 50]);
		expect(runAsync).toHaveBeenCalledTimes(1);

		await zoomView(view as never, Number.NaN);
		await zoomView(view as never, 0);
		signals.set("width", 0);
		await zoomView(view as never, 2);
		expect(runAsync).toHaveBeenCalledTimes(1);
	});
});
