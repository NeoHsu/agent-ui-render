import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type App,
	createApp,
	defineComponent,
	h,
	nextTick,
	ref,
	type Ref,
} from "vue";
import { useThemeControl } from "../src/composables/useThemeControl.js";
import type { ThemeControl, UITheme } from "../src/types.js";

const activeApps: App[] = [];

type ThemeState = ReturnType<typeof useThemeControl>;
type MatchMediaMock = {
	change: (matches: boolean) => void;
	removeEventListener: ReturnType<typeof vi.fn>;
};

function mockSystemTheme(initialMatches: boolean): MatchMediaMock {
	let listener: ((event: MediaQueryListEvent) => void) | undefined;
	const removeEventListener = vi.fn(
		(_name: string, candidate: (event: MediaQueryListEvent) => void) => {
			if (listener === candidate) listener = undefined;
		},
	);
	const mediaQuery = {
		matches: initialMatches,
		media: "(prefers-color-scheme: dark)",
		onchange: null,
		addEventListener: vi.fn(
			(_name: string, candidate: (event: MediaQueryListEvent) => void) => {
				listener = candidate;
			},
		),
		removeEventListener,
		dispatchEvent: vi.fn(),
		addListener: vi.fn(),
		removeListener: vi.fn(),
	};
	Object.defineProperty(window, "matchMedia", {
		configurable: true,
		writable: true,
		value: vi.fn(() => mediaQuery),
	});
	return {
		change(matches: boolean) {
			mediaQuery.matches = matches;
			listener?.({ matches } as MediaQueryListEvent);
		},
		removeEventListener,
	};
}

function mountTheme(options?: {
	hostTheme?: UITheme;
	fixedTheme?: UITheme;
	control?: ThemeControl;
}): {
	state: ThemeState;
	hostTheme: Ref<UITheme | undefined>;
	control: Ref<ThemeControl | undefined>;
} {
	const hostTheme = ref<UITheme | undefined>(options?.hostTheme);
	const fixedTheme = ref<UITheme | undefined>(options?.fixedTheme);
	const control = ref<ThemeControl | undefined>(options?.control);
	let state: ThemeState | undefined;
	const host = document.createElement("div");
	document.body.append(host);
	const app = createApp(
		defineComponent({
			setup() {
				state = useThemeControl({ hostTheme, fixedTheme, control });
				return () =>
					h("output", {
						"data-theme": state?.theme.value,
						"data-toggle": String(state?.canToggle.value),
					});
			},
		}),
	);
	activeApps.push(app);
	app.mount(host);
	if (!state) throw new Error("Theme control did not initialize");
	return { state, hostTheme, control };
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
	vi.restoreAllMocks();
});

const control: ThemeControl = {
	light: "executive-clean",
	dark: "technical-dark",
	default: "system",
};

describe("useThemeControl", () => {
	it("follows system preference until a manual toggle", async () => {
		const media = mockSystemTheme(true);
		const { state } = mountTheme({ control });
		expect(state.theme.value).toBe("technical-dark");
		expect(state.canToggle.value).toBe(true);

		state.toggle();
		expect(state.theme.value).toBe("executive-clean");
		media.change(false);
		media.change(true);
		await nextTick();
		expect(state.theme.value).toBe("executive-clean");
	});

	it("keeps host override authoritative and hides the internal action", () => {
		mockSystemTheme(false);
		const { state, hostTheme } = mountTheme({
			hostTheme: "report-light",
			control: { ...control, default: "dark" },
		});
		expect(state.theme.value).toBe("report-light");
		expect(state.canToggle.value).toBe(false);
		state.toggle();
		expect(state.theme.value).toBe("report-light");

		hostTheme.value = undefined;
		expect(state.theme.value).toBe("technical-dark");
		expect(state.canToggle.value).toBe(true);
	});

	it("uses configured light theme for print and restores runtime state", async () => {
		mockSystemTheme(false);
		const { state } = mountTheme({
			control: { ...control, default: "dark" },
		});
		expect(state.theme.value).toBe("technical-dark");

		window.dispatchEvent(new Event("beforeprint"));
		await nextTick();
		expect(state.theme.value).toBe("executive-clean");
		window.dispatchEvent(new Event("afterprint"));
		await nextTick();
		expect(state.theme.value).toBe("technical-dark");
	});

	it("cleans up media and print listeners", () => {
		const media = mockSystemTheme(false);
		const removeEventListener = vi.spyOn(window, "removeEventListener");
		mountTheme({ control });
		activeApps.pop()?.unmount();

		expect(media.removeEventListener).toHaveBeenCalledWith(
			"change",
			expect.any(Function),
		);
		expect(removeEventListener).toHaveBeenCalledWith(
			"beforeprint",
			expect.any(Function),
		);
		expect(removeEventListener).toHaveBeenCalledWith(
			"afterprint",
			expect.any(Function),
		);
	});
});
