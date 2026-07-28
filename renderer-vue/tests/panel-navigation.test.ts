import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type App,
	computed,
	createApp,
	defineComponent,
	h,
	nextTick,
	ref,
	type Ref,
} from "vue";
import {
	panelIdFromFragment,
	usePanelNavigation,
} from "../src/composables/usePanelNavigation.js";
import type { ReportPanel } from "../src/types.js";

const activeApps: App[] = [];
const panels: ReportPanel[] = [
	{ id: "first", label: "First", insights: ["first"] },
	{ id: "second-panel", label: "Second", insights: ["second"] },
];

type Navigation = ReturnType<typeof usePanelNavigation>;

function mountNavigation(syncFragment = true): {
	navigation: Navigation;
	sync: Ref<boolean>;
} {
	const sync = ref(syncFragment);
	let navigation: Navigation | undefined;
	const host = document.createElement("div");
	document.body.append(host);
	const app = createApp(
		defineComponent({
			setup() {
				navigation = usePanelNavigation({
					panels: computed(() => panels),
					syncFragment: sync,
				});
				return () => h("output", navigation?.activeId.value);
			},
		}),
	);
	activeApps.push(app);
	app.mount(host);
	if (!navigation) throw new Error("Panel navigation did not initialize");
	return { navigation, sync };
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
	window.history.replaceState(null, "", "/");
	vi.restoreAllMocks();
});

describe("usePanelNavigation", () => {
	it("parses only the exact governed panel fragment grammar", () => {
		expect(panelIdFromFragment("#panel=first")).toBe("first");
		expect(panelIdFromFragment("#panel=second-panel")).toBe("second-panel");
		expect(panelIdFromFragment("#panel=Second")).toBeUndefined();
		expect(panelIdFromFragment("#panel=first&extra=true")).toBeUndefined();
		expect(panelIdFromFragment("#other=first")).toBeUndefined();
	});

	it("deep-links to a valid panel and falls back for invalid fragments", () => {
		window.history.replaceState(null, "", "/report#panel=second-panel");
		const linked = mountNavigation();
		expect(linked.navigation.activeId.value).toBe("second-panel");
		activeApps.pop()?.unmount();

		window.history.replaceState(null, "", "/report#panel=missing");
		const fallback = mountNavigation();
		expect(fallback.navigation.activeId.value).toBe("first");
	});

	it("uses replaceState and responds to external hash changes", () => {
		const replaceState = vi.spyOn(window.history, "replaceState");
		const initialHistoryLength = window.history.length;
		const { navigation } = mountNavigation();

		navigation.activate("second-panel");
		expect(window.location.hash).toBe("#panel=second-panel");
		expect(window.history.length).toBe(initialHistoryLength);
		expect(replaceState).toHaveBeenCalledTimes(1);

		window.history.replaceState(null, "", "/#panel=first");
		window.dispatchEvent(new Event("hashchange"));
		expect(navigation.activeId.value).toBe("first");
	});

	it("supports host opt-out and removes its hash listener", async () => {
		window.history.replaceState(null, "", "/#panel=second-panel");
		const addEventListener = vi.spyOn(window, "addEventListener");
		const removeEventListener = vi.spyOn(window, "removeEventListener");
		const replaceState = vi.spyOn(window.history, "replaceState");
		const { navigation, sync } = mountNavigation(false);

		expect(navigation.activeId.value).toBe("first");
		navigation.activate("second-panel");
		expect(window.location.hash).toBe("#panel=second-panel");
		expect(replaceState).not.toHaveBeenCalled();
		expect(
			addEventListener.mock.calls.some(([name]) => name === "hashchange"),
		).toBe(false);

		sync.value = true;
		await nextTick();
		expect(
			addEventListener.mock.calls.some(([name]) => name === "hashchange"),
		).toBe(true);
		activeApps.pop()?.unmount();
		expect(
			removeEventListener.mock.calls.some(([name]) => name === "hashchange"),
		).toBe(true);
	});
});
