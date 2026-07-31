import { promises as fs } from "node:fs";

import { assert, type CdpSession, wait } from "./cdp-smoke.ts";

export async function auditV2Page(
	session: CdpSession,
	startupBudgetMs: number,
): Promise<number> {
	const { evaluate } = session;
	let readiness: {
		cards: number;
		svgs: number;
		markTabStops: number;
		errors: number;
		elapsedMs: number;
	};
	do {
		readiness = await evaluate(`(() => ({
		cards: document.querySelectorAll('[data-view-intent="chart"]').length,
		svgs: document.querySelectorAll('.vega-chart svg').length,
		markTabStops: document.querySelectorAll('.vega-chart g.role-mark > [role="graphics-symbol"][tabindex="0"]').length,
		errors: document.querySelectorAll('.chart-render-error').length,
		elapsedMs: performance.now()
	}))()`);
		if (
			readiness.cards === 44 &&
			readiness.svgs === 44 &&
			readiness.markTabStops === 44
		) {
			break;
		}
		await wait(100);
	} while (readiness.elapsedMs <= startupBudgetMs);
	assert(
		readiness.cards === 44 &&
			readiness.svgs === 44 &&
			readiness.markTabStops === 44 &&
			readiness.elapsedMs <= startupBudgetMs,
		`browser startup exceeded ${startupBudgetMs} ms: ${Math.round(readiness.elapsedMs)} ms, ${readiness.cards} cards, ${readiness.svgs} SVGs, ${readiness.markTabStops} interactive charts, ${readiness.errors} errors`,
	);
	const browserStartupMs = Math.round(readiness.elapsedMs);

	const initial = await evaluate<{
		cards: number;
		footers: number;
		svgs: number;
		errors: number;
		toolbars: number;
		resetButtons: number;
		zoomButtons: number;
		markTabStops: number;
		nestedTitles: number;
		technicalLegendLabels: number;
		trailXAxisLabels: number;
		chartShellBorder: number;
		interactionPosition: string;
		toolbarLaneHeightRange: number;
		toolbarLaneHeights: number[];
		interactionLegendOverlaps: number;
	}>(`(() => ({
	cards: document.querySelectorAll('[data-view-intent="chart"]').length,
	footers: document.querySelectorAll('.agent-ui-render > .footer').length,
	svgs: document.querySelectorAll('.vega-chart svg').length,
	errors: document.querySelectorAll('.chart-render-error').length,
	toolbars: document.querySelectorAll('.chart-interaction-bar').length,
	resetButtons: document.querySelectorAll('.chart-reset-button').length,
	zoomButtons: document.querySelectorAll('.chart-icon-button').length,
	markTabStops: document.querySelectorAll('.vega-chart g.role-mark > [role="graphics-symbol"][tabindex="0"]').length,
	nestedTitles: [...document.querySelectorAll('.view-card')].filter((card) => {
		const title = card.querySelector(':scope > h2')?.textContent?.trim();
		return [...card.querySelectorAll('.vega-chart .role-title-text')].some((item) => item.textContent?.trim() === title);
	}).length,
	technicalLegendLabels: [...document.querySelectorAll('g.role-legend-label text')].filter((item) => item.textContent?.trim() === 'value_b').length,
	trailXAxisLabels: (() => {
		const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Trail');
		const axis = [...card.querySelectorAll('g.role-axis')].find((item) => item.getAttribute('aria-label')?.startsWith('X-axis'));
		return axis?.querySelectorAll('text').length ?? -1;
	})(),
	chartShellBorder: parseFloat(getComputedStyle(document.querySelector('.vega-chart-shell')).borderTopWidth),
	interactionPosition: getComputedStyle(document.querySelector('.chart-interaction-bar')).position,
	toolbarLaneHeightRange: (() => {
		const heights = [...document.querySelectorAll('.view-card-half .chart-toolbar-lane')].map((item) => item.getBoundingClientRect().height);
		return Math.max(...heights) - Math.min(...heights);
	})(),
	toolbarLaneHeights: [...new Set([...document.querySelectorAll('.view-card-half .chart-toolbar-lane')].map((item) => item.getBoundingClientRect().height))],
	interactionLegendOverlaps: [...document.querySelectorAll('.chart-interaction-bar')].filter((bar) => {
		const card = bar.closest('.view-card');
		const legend = card?.querySelector('g.role-legend');
		if (!legend) return false;
		const a = bar.getBoundingClientRect();
		const b = legend.getBoundingClientRect();
		return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
	}).length
}))()`);
	assert(initial.cards === 44, `expected 44 chart cards, got ${initial.cards}`);
	assert(
		initial.footers === 1,
		`expected one report footer, got ${initial.footers}`,
	);
	assert(initial.svgs === 44, `expected 44 SVG charts, got ${initial.svgs}`);
	assert(
		initial.errors === 0,
		`expected no chart errors, got ${initial.errors}`,
	);
	assert(
		initial.toolbars === 8,
		`expected 8 interaction toolbars, got ${initial.toolbars}`,
	);
	assert(
		initial.resetButtons === 0,
		`expected reset controls to stay hidden until active, got ${initial.resetButtons}`,
	);
	assert(
		initial.zoomButtons === 4,
		"zoom charts should expose minus and plus controls",
	);
	assert(
		initial.markTabStops === 44,
		"each chart should expose one roving mark tab stop",
	);
	assert(
		initial.nestedTitles === 0,
		"card titles should not be repeated inside plots",
	);
	assert(
		initial.technicalLegendLabels === 0,
		"folded series legends should use presentation labels",
	);
	assert(
		initial.trailXAxisLabels > 0 && initial.trailXAxisLabels <= 8,
		`Trail x-axis should stay readable, got ${initial.trailXAxisLabels} labels`,
	);
	assert(
		initial.chartShellBorder === 0,
		"plot shell should not create a nested card frame",
	);
	assert(
		initial.interactionPosition === "static",
		"interaction controls should stay in the dedicated toolbar lane",
	);
	assert(
		initial.toolbarLaneHeightRange === 0,
		`half-width charts should share toolbar height, got ${initial.toolbarLaneHeights.join(", ")}`,
	);
	assert(
		initial.interactionLegendOverlaps === 0,
		"interaction controls should not overlap chart legends",
	);

	const axeSource = await fs.readFile(
		new URL(
			"../renderer-vue/node_modules/axe-core/axe.min.js",
			import.meta.url,
		),
		"utf8",
	);
	await evaluate<void>(axeSource);
	const accessibilityViolations = await evaluate<
		Array<{
			id: string;
			impact: string | null;
			nodes: number;
			targets: string[][];
			html: string[];
		}>
	>(`axe.run(document, { resultTypes: ['violations'] }).then((result) =>
	result.violations
		.filter((violation) => ['critical', 'serious'].includes(violation.impact))
		.map((violation) => ({
			id: violation.id,
			impact: violation.impact,
			nodes: violation.nodes.length,
			targets: violation.nodes.slice(0, 12).map((node) => node.target),
			html: violation.nodes.slice(0, 12).map((node) => node.html)
		})))`);
	assert(
		accessibilityViolations.length === 0,
		`serious accessibility violations: ${JSON.stringify(accessibilityViolations)}`,
	);
	return browserStartupMs;
}

export async function auditV2ResponsiveAndLite(
	session: CdpSession,
	liteHtmlUrl: string,
): Promise<void> {
	const { send, evaluate, waitForCondition: waitForBrowserCondition } = session;
	await send("Emulation.setDeviceMetricsOverride", {
		width: 390,
		height: 844,
		deviceScaleFactor: 1,
		mobile: true,
	});
	await wait(100);
	const textLayout = await evaluate<{
		viewportWidth: number;
		pageWidth: number;
		tableWidth: number;
	}>(`(() => {
	const root = document.querySelector('.agent-ui-render');
	const token = 'IncidentIdentifier_' + 'A'.repeat(320);

	const alerts = document.createElement('section');
	alerts.className = 'alerts';
	const alert = document.createElement('article');
	alert.className = 'alert';
	const alertTitle = document.createElement('strong');
	alertTitle.textContent = token;
	const alertContent = document.createElement('p');
	alertContent.textContent = token;
	alert.append(alertTitle, alertContent);
	alerts.append(alert);

	const card = document.createElement('section');
	card.className = 'card';
	const tableWrap = document.createElement('div');
	tableWrap.className = 'table-wrap';
	const table = document.createElement('table');
	const header = document.createElement('th');
	header.className = 'column-string';
	header.textContent = token;
	const cell = document.createElement('td');
	cell.className = 'column-string';
	cell.textContent = token;
	const headRow = document.createElement('tr');
	headRow.append(header);
	const bodyRow = document.createElement('tr');
	bodyRow.append(cell);
	const tableHead = document.createElement('thead');
	tableHead.append(headRow);
	const tableBody = document.createElement('tbody');
	tableBody.append(bodyRow);
	table.append(tableHead, tableBody);
	tableWrap.append(table);
	card.append(tableWrap);
	root.append(alerts, card);

	const result = {
		viewportWidth: document.documentElement.clientWidth,
		pageWidth: document.documentElement.scrollWidth,
		tableWidth: table.scrollWidth,
	};
	alerts.remove();
	card.remove();
	return result;
})()`);
	assert(
		textLayout.pageWidth <= textLayout.viewportWidth,
		`long text overflowed the mobile viewport: ${textLayout.pageWidth}/${textLayout.viewportWidth} px`,
	);
	assert(
		textLayout.tableWidth <= 700,
		`long table text created an excessively wide table: ${textLayout.tableWidth} px`,
	);

	await send("Page.navigate", { url: liteHtmlUrl });
	const liteReady = await waitForBrowserCondition(
		"Boolean(document.querySelector('.agent-ui-render h1'))",
	);
	assert(liteReady, "lite renderer did not mount its report");
	const liteRenderer = await evaluate<{
		title: string;
		hasAdvancedRuntime: boolean;
		hasUnsafeEval: boolean;
	}>(`(() => ({
	title: document.querySelector('.agent-ui-render h1')?.textContent ?? '',
	hasAdvancedRuntime: document.documentElement.innerHTML.includes('External Vega resource blocked'),
	hasUnsafeEval: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content.includes("'unsafe-eval'") ?? false,
}))()`);
	assert(
		liteRenderer.title === "Revenue Overview",
		"lite renderer showed the wrong report",
	);
	assert(
		!liteRenderer.hasAdvancedRuntime,
		"v1 HTML unexpectedly embedded the advanced Vega runtime",
	);
	assert(
		!liteRenderer.hasUnsafeEval,
		"v1 HTML should not permit eval without the Vega runtime",
	);
}
