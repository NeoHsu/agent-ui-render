import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type App,
	computed,
	createApp,
	defineComponent,
	h,
	nextTick,
	shallowRef,
} from "vue";
import type { TopLevelSpec } from "vega-lite";

const runtime = vi.hoisted(() => ({
	compileTrustedSpec: vi.fn(() => ({ marks: [] })),
	views: [] as Array<{
		runAsync: ReturnType<typeof vi.fn>;
		finalize: ReturnType<typeof vi.fn>;
	}>,
}));
const keyboard = vi.hoisted(() => ({
	removers: [] as Array<ReturnType<typeof vi.fn>>,
	installKeyboardInteractions: vi.fn(() => {
		const remove = vi.fn();
		keyboard.removers.push(remove);
		return remove;
	}),
}));

vi.mock("../src/composables/vega-runtime.js", () => ({
	compileTrustedSpec: runtime.compileTrustedSpec,
	createTrustedView: vi.fn(() => {
		const view = {
			runAsync: vi.fn(async () => undefined),
			finalize: vi.fn(),
		};
		runtime.views.push(view);
		return view;
	}),
	zoomView: vi.fn(async () => undefined),
}));

vi.mock("../src/composables/vega-keyboard.js", () => ({
	installKeyboardInteractions: keyboard.installKeyboardInteractions,
}));

import { useVegaLiteView } from "../src/composables/useVegaLiteView.js";

const activeApps: App[] = [];

async function settleRender(): Promise<void> {
	await nextTick();
	await nextTick();
	await Promise.resolve();
}

function mountView() {
	const theme = shallowRef("report-light");
	const spec = shallowRef<TopLevelSpec>({
		data: { values: [] },
		mark: "line",
	});
	const hostElement = shallowRef<HTMLElement | null>(null);
	const app = createApp(
		defineComponent({
			setup() {
				useVegaLiteView(
					hostElement,
					computed(() => spec.value),
					computed(() => theme.value),
				);
				return () =>
					h("div", {
						ref: (element: unknown) => {
							hostElement.value = element as HTMLElement | null;
						},
					});
			},
		}),
	);
	const host = document.createElement("div");
	document.body.append(host);
	activeApps.push(app);
	app.mount(host);
	return { app, theme };
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
	runtime.compileTrustedSpec.mockClear();
	runtime.views.splice(0);
	keyboard.installKeyboardInteractions.mockClear();
	keyboard.removers.splice(0);
});

describe("useVegaLiteView", () => {
	it("finalizes and rebuilds one trusted view when effective theme changes", async () => {
		const { app, theme } = mountView();
		await settleRender();
		expect(runtime.views).toHaveLength(1);
		expect(runtime.compileTrustedSpec).toHaveBeenCalledTimes(1);
		expect(keyboard.installKeyboardInteractions).toHaveBeenCalledTimes(1);

		theme.value = "technical-dark";
		await settleRender();
		expect(runtime.views).toHaveLength(2);
		expect(runtime.views[0]?.finalize).toHaveBeenCalledTimes(1);
		expect(keyboard.removers[0]).toHaveBeenCalledTimes(1);
		expect(runtime.compileTrustedSpec).toHaveBeenCalledTimes(2);
		expect(keyboard.installKeyboardInteractions).toHaveBeenCalledTimes(2);

		activeApps.pop();
		app.unmount();
		expect(runtime.views[1]?.finalize).toHaveBeenCalledTimes(1);
		expect(keyboard.removers[1]).toHaveBeenCalledTimes(1);
	});
});
