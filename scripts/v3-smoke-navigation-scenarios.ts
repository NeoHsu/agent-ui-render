import { assert, wait } from "./cdp-smoke.ts";
import { panelLabels, type V3SmokeDriver } from "./v3-smoke-driver.ts";

export async function startV3Report(
	driver: V3SmokeDriver,
	richHtmlUrl: string,
	startupBudgetMs: number,
): Promise<number> {
	const { session, setViewport, setColorScheme } = driver;
	const { send, evaluate, waitForCondition } = session;

	await send("Page.enable");
	await send("Network.enable");
	await send("Log.enable");
	await setViewport(1600, 1800);
	await setColorScheme("light");
	await send("Page.navigate", { url: `${richHtmlUrl}#panel=executive` });

	let readiness: {
		tabs: number;
		panels: number;
		activeCards: number;
		tables: number;
		footers: number;
		errors: number;
		elapsedMs: number;
	};
	do {
		readiness = await evaluate(`(() => {
		const active = document.querySelector('[role="tabpanel"]:not([hidden])');
		return {
			tabs: document.querySelectorAll('[role="tab"]').length,
			panels: document.querySelectorAll('[role="tabpanel"]').length,
			activeCards: active?.querySelectorAll('.view-card').length ?? 0,
			tables: active?.querySelectorAll('.table-wrap').length ?? 0,
			footers: document.querySelectorAll('.agent-ui-render > .footer').length,
			errors: document.querySelectorAll('.chart-render-error').length,
			elapsedMs: performance.now()
		};
	})()`);
		if (
			readiness.tabs === 11 &&
			readiness.panels === 11 &&
			readiness.activeCards === 3 &&
			readiness.tables === 1 &&
			readiness.footers === 1 &&
			readiness.errors === 0
		) {
			break;
		}
		await wait(50);
	} while (readiness.elapsedMs <= startupBudgetMs);
	assert(
		readiness.tabs === 11 &&
			readiness.panels === 11 &&
			readiness.activeCards === 3 &&
			readiness.tables === 1 &&
			readiness.footers === 1 &&
			readiness.errors === 0 &&
			readiness.elapsedMs <= startupBudgetMs,
		`v3 startup exceeded ${startupBudgetMs} ms: ${JSON.stringify(readiness)}`,
	);
	const startupMs = Math.round(readiness.elapsedMs);

	const initial = await evaluate<{
		labels: string[];
		headings: string[];
		selected: string[];
		tabIndexes: number[];
		mountedPanelContents: number;
		theme: string;
	}>(`(() => ({
	labels: [...document.querySelectorAll('[role="tab"]')].map((item) => item.textContent.trim()),
	headings: [...document.querySelectorAll('[role="tabpanel"]')].map((panel) => panel.querySelector('h2')?.textContent.trim() ?? ''),
	selected: [...document.querySelectorAll('[role="tab"]')].map((item) => item.getAttribute('aria-selected')),
	tabIndexes: [...document.querySelectorAll('[role="tab"]')].map((item) => item.tabIndex),
	mountedPanelContents: document.querySelectorAll('[role="tabpanel"] .report-content').length,
	theme: document.querySelector('.agent-ui-render')?.dataset.theme ?? ''
}))()`);
	assert(
		JSON.stringify(initial.labels) === JSON.stringify(panelLabels),
		"v3 panel labels changed",
	);
	assert(
		initial.headings[0] === "Executive overview",
		"initial v3 heading is incorrect",
	);
	assert(
		initial.headings.slice(1).every((heading) => heading === ""),
		"inactive panel content mounted",
	);
	assert(
		initial.selected.filter((value) => value === "true").length === 1,
		"one tab must be selected",
	);
	assert(
		initial.tabIndexes.filter((value) => value === 0).length === 1,
		"one tab must be tabbable",
	);
	assert(
		initial.mountedPanelContents === 1,
		"only active panel content should mount",
	);
	assert(
		initial.theme === "executive-clean",
		`system light theme mismatch: ${initial.theme}`,
	);

	await setColorScheme("dark");
	assert(
		await waitForCondition(
			"document.querySelector('.agent-ui-render')?.dataset.theme === 'technical-dark'",
		),
		"system dark preference did not apply",
	);
	await setColorScheme("light");
	assert(
		await waitForCondition(
			"document.querySelector('.agent-ui-render')?.dataset.theme === 'executive-clean'",
		),
		"system light preference did not restore",
	);
	return startupMs;
}

export async function auditV3DirectNavigation(
	driver: V3SmokeDriver,
	richHtmlUrl: string,
	legacySwitchBudgetMs: number,
	advancedSwitchBudgetMs: number,
): Promise<{ legacySwitchMs: number; advancedSwitchMs: number }> {
	const { session, switchPanel, activePanelId } = driver;
	const { send, evaluate, waitForCondition } = session;

	await send("Page.navigate", { url: "about:blank" });
	await waitForCondition("document.readyState === 'complete'");
	await send("Page.navigate", { url: `${richHtmlUrl}#panel=latency` });
	assert(
		await waitForCondition(`(() => {
		const active = document.querySelector('[role="tabpanel"]:not([hidden])');
		return active?.id.endsWith('-panel-latency') && active.querySelectorAll('.vega-chart svg').length === 2;
	})()`),
		"direct v3 fragment did not mount the latency panel",
	);
	const directFragment = await evaluate<{
		activeId: string;
		heading: string;
		mounted: number;
		hiddenContents: number;
	}>(`(() => {
	const active = document.querySelector('[role="tabpanel"]:not([hidden])');
	return {
		activeId: active?.id.split('-panel-').at(-1) ?? '',
		heading: active?.querySelector('h2')?.textContent.trim() ?? '',
		mounted: document.querySelectorAll('[role="tabpanel"] .report-content').length,
		hiddenContents: document.querySelectorAll('[role="tabpanel"][hidden] .report-content').length
	};
})()`);
	assert(
		directFragment.activeId === "latency",
		"direct fragment selected wrong panel",
	);
	assert(
		directFragment.heading === "Synthetic latency",
		"direct fragment heading mismatch",
	);
	assert(
		directFragment.mounted === 1 && directFragment.hiddenContents === 0,
		"direct fragment mounted hidden content",
	);

	const historyLength = await evaluate<number>("history.length");
	await switchPanel("throughput", 2);
	assert(
		(await activePanelId()) === "throughput",
		"throughput panel did not activate",
	);
	assert(
		(await evaluate<string>("location.hash")) === "#panel=throughput",
		"panel click did not replace the fragment",
	);
	assert(
		(await evaluate<number>("history.length")) === historyLength,
		"panel switch added browser history",
	);

	const legacySwitchMs = await switchPanel("executive", 0);
	assert(
		legacySwitchMs <= legacySwitchBudgetMs,
		`legacy panel switch exceeded ${legacySwitchBudgetMs} ms: ${Math.round(legacySwitchMs)} ms`,
	);
	const advancedSwitchMs = await switchPanel("latency", 2);
	assert(
		advancedSwitchMs <= advancedSwitchBudgetMs,
		`advanced panel switch exceeded ${advancedSwitchBudgetMs} ms: ${Math.round(advancedSwitchMs)} ms`,
	);
	return { legacySwitchMs, advancedSwitchMs };
}

export async function auditV3KeyboardNavigation(
	driver: V3SmokeDriver,
): Promise<void> {
	const { session, switchPanel, pressKey } = driver;
	const { evaluate, waitForCondition } = session;

	await switchPanel("executive", 0);
	await evaluate<void>(
		`document.querySelector('[role="tab"][aria-selected="true"]').focus()`,
	);
	await pressKey("ArrowRight");
	assert(
		await waitForCondition("location.hash === '#panel=adoption'"),
		"ArrowRight did not activate Adoption",
	);
	assert(
		(await evaluate<string>("document.activeElement?.textContent.trim()")) ===
			"Adoption",
		"ArrowRight did not move tab focus",
	);
	await pressKey("End");
	assert(
		await waitForCondition("location.hash === '#panel=methodology'"),
		"End did not activate the last panel",
	);
	await pressKey("ArrowLeft");
	assert(
		await waitForCondition("location.hash === '#panel=operations'"),
		"ArrowLeft did not activate the previous panel",
	);
	await pressKey("Home");
	assert(
		await waitForCondition("location.hash === '#panel=executive'"),
		"Home did not activate the first panel",
	);

	await evaluate<void>(
		"document.querySelector('.panel-heading .methodology-trigger').click()",
	);
	assert(
		await waitForCondition(`(() => {
		const trigger = document.querySelector('.panel-heading .methodology-trigger');
		return trigger?.getAttribute('aria-expanded') === 'true' &&
			Boolean(document.getElementById(trigger.getAttribute('aria-controls')));
	})()`),
		"methodology click did not open a mounted target",
	);
	await evaluate<void>(
		"document.querySelector('.panel-heading .methodology-trigger').click()",
	);
	assert(
		await waitForCondition(
			"document.querySelector('.panel-heading .methodology-trigger')?.getAttribute('aria-expanded') === 'false'",
		),
		"methodology click did not close disclosure",
	);
	await evaluate<void>(
		"document.querySelector('.panel-heading .methodology-trigger').focus()",
	);
	await pressKey(" ", "Space");
	assert(
		await waitForCondition(
			"document.querySelector('.panel-heading .methodology-trigger')?.getAttribute('aria-expanded') === 'true'",
		),
		"methodology Space key did not open disclosure",
	);
	await evaluate<void>(`(() => {
	const trigger = document.querySelector('.panel-heading .methodology-trigger');
	const target = document.getElementById(trigger.getAttribute('aria-controls'));
	target.querySelector('a').focus();
})()`);
	await pressKey("Escape");
	const disclosureClosed = await evaluate<{
		expanded: string | null;
		focused: boolean;
	}>(`(() => {
	const trigger = document.querySelector('.panel-heading .methodology-trigger');
	return {
		expanded: trigger?.getAttribute('aria-expanded') ?? null,
		focused: document.activeElement === trigger
	};
})()`);
	assert(
		disclosureClosed.expanded === "false" && disclosureClosed.focused,
		"methodology Escape did not close and return focus",
	);
}

export async function auditV3ThemeSwitching(
	driver: V3SmokeDriver,
): Promise<void> {
	const { session, switchPanel, setColorScheme } = driver;
	const { evaluate, waitForCondition } = session;

	await switchPanel("latency", 2);
	const beforeTheme = await evaluate<{ color: string; svgs: number }>(`(() => {
	const svg = document.querySelector('.vega-chart svg');
	svg.dataset.themeProbe = 'old';
	return {
		color: getComputedStyle(document.querySelector('.vega-chart g.role-axis text')).fill,
		svgs: document.querySelectorAll('.vega-chart svg').length
	};
})()`);
	await evaluate<void>("document.querySelector('.theme-toggle').click()");
	assert(
		await waitForCondition(`document.querySelector('.agent-ui-render')?.dataset.theme === 'technical-dark' &&
		document.querySelectorAll('.vega-chart svg').length === 2 &&
		!document.querySelector('.vega-chart svg[data-theme-probe]')`),
		"manual dark theme did not rebuild active Vega charts",
	);
	const afterTheme = await evaluate<{ color: string; svgs: number }>(`(() => ({
	color: getComputedStyle(document.querySelector('.vega-chart g.role-axis text')).fill,
	svgs: document.querySelectorAll('.vega-chart svg').length
}))()`);
	assert(
		beforeTheme.svgs === 2 && afterTheme.svgs === 2,
		"theme changed mounted chart count",
	);
	assert(
		beforeTheme.color !== afterTheme.color,
		"theme did not recolor Vega axis text",
	);
	await setColorScheme("dark");
	await setColorScheme("light");
	assert(
		(await evaluate<string>(
			"document.querySelector('.agent-ui-render')?.dataset.theme",
		)) === "technical-dark",
		"manual theme should stop following system preference",
	);
	await evaluate<void>("document.querySelector('.theme-toggle').click()");
	assert(
		await waitForCondition(
			"document.querySelector('.agent-ui-render')?.dataset.theme === 'executive-clean'",
		),
		"manual light theme did not restore",
	);
}
