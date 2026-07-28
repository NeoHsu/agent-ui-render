import {
	computed,
	onBeforeUnmount,
	onMounted,
	type Ref,
	shallowRef,
	watch,
} from "vue";
import type { ReportPanel } from "../types.js";

export type PanelNavigationOptions = {
	panels: Readonly<Ref<readonly ReportPanel[]>>;
	syncFragment: Readonly<Ref<boolean>>;
};

export function usePanelNavigation(options: PanelNavigationOptions) {
	const active = shallowRef(initialPanelId(options));
	let mounted = false;
	let listening = false;

	function activate(id: string, updateFragment = true): void {
		if (!options.panels.value.some((panel) => panel.id === id)) return;
		active.value = id;
		if (mounted && updateFragment && options.syncFragment.value) {
			replaceFragment(id);
		}
	}

	function syncFromFragment(): void {
		const fallback = firstPanelId(options.panels.value);
		const requested = panelIdFromFragment(window.location.hash);
		const next = options.panels.value.some((panel) => panel.id === requested)
			? requested
			: fallback;
		if (next) active.value = next;
	}

	function onHashChange(): void {
		syncFromFragment();
	}

	function addHashListener(): void {
		if (listening) return;
		window.addEventListener("hashchange", onHashChange);
		listening = true;
	}

	function removeHashListener(): void {
		if (!listening) return;
		window.removeEventListener("hashchange", onHashChange);
		listening = false;
	}

	watch(
		options.panels,
		(panels) => {
			if (panels.some((panel) => panel.id === active.value)) return;
			const fallback = firstPanelId(panels);
			if (fallback) activate(fallback);
		},
		{ flush: "sync" },
	);

	watch(options.syncFragment, (enabled) => {
		if (!mounted) return;
		if (enabled) {
			syncFromFragment();
			addHashListener();
		} else {
			removeHashListener();
		}
	});

	onMounted(() => {
		mounted = true;
		if (options.syncFragment.value) {
			syncFromFragment();
			addHashListener();
		}
	});

	onBeforeUnmount(() => {
		mounted = false;
		removeHashListener();
	});

	return {
		activeId: computed(() => active.value),
		activate,
	};
}

function initialPanelId(options: PanelNavigationOptions): string {
	const fallback = firstPanelId(options.panels.value);
	if (
		typeof window === "undefined" ||
		!options.syncFragment.value ||
		!fallback
	) {
		return fallback;
	}
	const requested = panelIdFromFragment(window.location.hash);
	return options.panels.value.some((panel) => panel.id === requested)
		? (requested ?? fallback)
		: fallback;
}

function firstPanelId(panels: readonly ReportPanel[]): string {
	return panels[0]?.id ?? "";
}

export function panelIdFromFragment(fragment: string): string | undefined {
	return /^#panel=([a-z][a-z0-9]*(?:-[a-z0-9]+)*)$/.exec(fragment)?.[1];
}

function replaceFragment(id: string): void {
	try {
		const url = new URL(window.location.href);
		url.hash = `panel=${id}`;
		window.history.replaceState(window.history.state, "", url.toString());
	} catch {
		// Sandboxed hosts may deny History API writes; do not add a history entry.
	}
}
