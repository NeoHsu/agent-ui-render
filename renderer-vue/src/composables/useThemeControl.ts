import {
	computed,
	onBeforeUnmount,
	onMounted,
	type Ref,
	shallowRef,
	watch,
} from "vue";
import type { ThemeControl, UITheme } from "../types.js";

export type ThemeControlOptions = {
	hostTheme: Readonly<Ref<UITheme | undefined>>;
	fixedTheme: Readonly<Ref<UITheme | undefined>>;
	control: Readonly<Ref<ThemeControl | undefined>>;
};

type ManualThemeMode = "light" | "dark" | null;

export function useThemeControl(options: ThemeControlOptions) {
	const manualMode = shallowRef<ManualThemeMode>(null);
	const systemDark = shallowRef(false);
	const printing = shallowRef(false);
	let mediaQuery: MediaQueryList | null = null;
	if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
		mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
		systemDark.value = mediaQuery.matches;
	}

	const theme = computed<UITheme>(() => {
		if (options.hostTheme.value) return options.hostTheme.value;
		const control = options.control.value;
		if (control) {
			if (printing.value) return control.light;
			const selected = manualMode.value ?? control.default;
			const dark =
				selected === "dark" || (selected === "system" && systemDark.value);
			return dark ? control.dark : control.light;
		}
		return options.fixedTheme.value ?? "report-light";
	});
	const canToggle = computed(
		() => Boolean(options.control.value) && !options.hostTheme.value,
	);
	const isDark = computed(() => theme.value === "technical-dark");

	function toggle(): void {
		if (!canToggle.value) return;
		manualMode.value = isDark.value ? "light" : "dark";
	}

	function onSystemThemeChange(event: MediaQueryListEvent): void {
		systemDark.value = event.matches;
	}

	function onBeforePrint(): void {
		printing.value = true;
	}

	function onAfterPrint(): void {
		printing.value = false;
	}

	watch(options.control, () => {
		manualMode.value = null;
	});

	onMounted(() => {
		mediaQuery?.addEventListener("change", onSystemThemeChange);
		window.addEventListener("beforeprint", onBeforePrint);
		window.addEventListener("afterprint", onAfterPrint);
	});

	onBeforeUnmount(() => {
		mediaQuery?.removeEventListener("change", onSystemThemeChange);
		mediaQuery = null;
		window.removeEventListener("beforeprint", onBeforePrint);
		window.removeEventListener("afterprint", onAfterPrint);
	});

	return {
		theme,
		canToggle,
		isDark,
		toggle,
	};
}
