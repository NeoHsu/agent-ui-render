import type { View } from "vega";
import type { TopLevelSpec } from "vega-lite";
import {
	type ComputedRef,
	nextTick,
	onBeforeUnmount,
	readonly,
	type ShallowRef,
	shallowRef,
	watch,
} from "vue";
import { installKeyboardInteractions } from "./vega-keyboard.js";
import {
	compileTrustedSpec,
	createTrustedView,
	zoomView,
} from "./vega-runtime.js";
import {
	createTooltipHandler,
	emptyTooltipState,
	type VegaTooltipState,
} from "./vega-tooltip.js";

export type {
	VegaTooltipEntry,
	VegaTooltipState,
} from "./vega-tooltip.js";

export function useVegaLiteView(
	host: Readonly<ShallowRef<HTMLElement | null>>,
	spec: ComputedRef<TopLevelSpec>,
	theme: ComputedRef<string>,
) {
	const activeView = shallowRef<View | null>(null);
	const error = shallowRef<string | null>(null);
	const interactionActive = shallowRef(false);
	const tooltip = shallowRef<VegaTooltipState>(emptyTooltipState());
	let generation = 0;
	let removeKeyboardInteractions: (() => void) | null = null;

	const handleTooltip = createTooltipHandler(host, tooltip);

	function resetViewState(): void {
		removeKeyboardInteractions?.();
		removeKeyboardInteractions = null;
		activeView.value?.finalize();
		activeView.value = null;
		error.value = null;
		interactionActive.value = false;
		tooltip.value = { ...tooltip.value, visible: false };
	}

	async function render(): Promise<void> {
		const currentGeneration = ++generation;
		resetViewState();
		await nextTick();
		if (!host.value || currentGeneration !== generation) return;

		try {
			const compiled = compileTrustedSpec(spec.value, host.value);
			const view = createTrustedView(
				compiled,
				host.value,
				handleTooltip,
				(active) => {
					interactionActive.value = active;
				},
			);
			activeView.value = view;
			await view.runAsync();
			if (currentGeneration !== generation) {
				view.finalize();
			} else if (host.value) {
				removeKeyboardInteractions = installKeyboardInteractions(
					host.value,
					tooltip,
				);
			}
		} catch (cause) {
			if (currentGeneration !== generation) return;
			activeView.value?.finalize();
			activeView.value = null;
			error.value = cause instanceof Error ? cause.message : String(cause);
		}
	}

	async function resetInteraction(): Promise<void> {
		await render();
	}

	async function zoomBy(factor: number): Promise<void> {
		if (activeView.value) await zoomView(activeView.value, factor);
	}

	watch([spec, theme], render, { immediate: true, flush: "post" });

	onBeforeUnmount(() => {
		generation += 1;
		resetViewState();
	});

	return {
		error: readonly(error),
		interactionActive: readonly(interactionActive),
		tooltip: readonly(tooltip),
		rerender: render,
		resetInteraction,
		zoomBy,
	};
}
