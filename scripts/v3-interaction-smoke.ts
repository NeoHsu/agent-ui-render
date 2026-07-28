type ScriptGlobals = {
	Bun: {
		file: (path: string | URL) => { text: () => Promise<string> };
		write: (path: string, data: Uint8Array) => Promise<number>;
	};
	process: {
		argv: string[];
		stdout: { write: (output: string) => void };
	};
};

const scriptGlobals = globalThis as typeof globalThis & ScriptGlobals;
const port = Number(scriptGlobals.process.argv[2]);
const startupBudgetMs = Number(scriptGlobals.process.argv[3]);
const legacySwitchBudgetMs = Number(scriptGlobals.process.argv[4]);
const advancedSwitchBudgetMs = Number(scriptGlobals.process.argv[5]);
const richHtmlUrl = scriptGlobals.process.argv[6];
const staticHtmlUrl = scriptGlobals.process.argv[7];
const screenshotDirectory = scriptGlobals.process.argv[8];
if (
	!Number.isInteger(port) ||
	port <= 0 ||
	!Number.isInteger(startupBudgetMs) ||
	startupBudgetMs <= 0 ||
	!Number.isInteger(legacySwitchBudgetMs) ||
	legacySwitchBudgetMs <= 0 ||
	!Number.isInteger(advancedSwitchBudgetMs) ||
	advancedSwitchBudgetMs <= 0 ||
	!richHtmlUrl?.startsWith("file:") ||
	!staticHtmlUrl?.startsWith("file:")
) {
	throw new Error(
		"Usage: bun scripts/v3-interaction-smoke.ts <port> <startup-ms> <legacy-switch-ms> <advanced-switch-ms> <rich-file-url> <static-file-url> [screenshot-directory]",
	);
}

const panelIds = [
	"executive",
	"adoption",
	"quality",
	"latency",
	"throughput",
	"reliability",
	"capacity",
	"segments",
	"cohorts",
	"operations",
	"methodology",
] as const;
const panelLabels = [
	"Executive",
	"Adoption",
	"Quality",
	"Latency",
	"Throughput",
	"Reliability",
	"Capacity",
	"Segments",
	"Cohorts",
	"Operations",
	"Methodology",
];
const panelHeadings = [
	"Executive overview",
	"Synthetic adoption",
	"Synthetic quality",
	"Synthetic latency",
	"Synthetic throughput",
	"Synthetic reliability",
	"Synthetic capacity",
	"Synthetic segments",
	"Synthetic cohorts",
	"Synthetic operations",
	"Methodology and limitations",
];

type CdpResult = {
	result?: { result?: { value?: unknown }; data?: string };
	exceptionDetails?: unknown;
	error?: { message: string };
};

type Pending = {
	resolve: (value: CdpResult) => void;
	reject: (error: Error) => void;
};

function assert(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

async function wait(milliseconds: number): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function readFileUrl(url: string, label: string): Promise<string> {
	try {
		return await scriptGlobals.Bun.file(new URL(url)).text();
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`Unable to read ${label}: ${detail}`);
	}
}

async function readModuleFile(relativePath: string, label: string): Promise<string> {
	try {
		const url = new URL(relativePath, import.meta.url);
		return await scriptGlobals.Bun.file(url).text();
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`Unable to read ${label}: ${detail}`);
	}
}

const staticHtml = await readFileUrl(staticHtmlUrl, "static v3 HTML");
assert(staticHtml.includes('class="card report-toc"'), "static v3 TOC missing");
for (let index = 0; index < panelIds.length; index += 1) {
	assert(
		staticHtml.includes(
			`<h2 id="panel-${panelIds[index]}-heading">${panelHeadings[index]}</h2>`,
		),
		`static v3 panel heading missing: ${panelHeadings[index]}`,
	);
}
assert(
	(staticHtml.match(/<footer class="footer">/g) ?? []).length === 1,
	"static v3 report must contain exactly one footer",
);
assert(
	(staticHtml.match(/<details class="methodology-content" open>/g) ?? [])
		.length >= 11,
	"static v3 report should expand panel and view methodology",
);
assert(!staticHtml.includes("<script"), "static v3 report must not contain JavaScript");

const targets = (await fetch(`http://127.0.0.1:${port}/json`).then((response) =>
	response.json(),
)) as Array<{ type: string; webSocketDebuggerUrl: string }>;
const page = targets.find((target) => target.type === "page");
if (!page) throw new Error("Chrome page target not found");

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise<void>((resolve, reject) => {
	socket.addEventListener("open", () => resolve(), { once: true });
	socket.addEventListener(
		"error",
		() => reject(new Error("CDP WebSocket failed")),
		{ once: true },
	);
});

let nextId = 1;
const pending = new Map<number, Pending>();
const externalRequests: string[] = [];
const contentSecurityPolicyErrors: string[] = [];
socket.addEventListener("message", (event) => {
	let message: CdpResult & {
		id?: number;
		method?: string;
		params?: {
			request?: { url?: unknown };
			entry?: { level?: unknown; text?: unknown };
		};
	};
	try {
		message = JSON.parse(String(event.data)) as typeof message;
	} catch {
		return;
	}
	if (message.method === "Network.requestWillBeSent") {
		const url = message.params?.request?.url;
		if (typeof url === "string" && /^https?:/i.test(url)) {
			externalRequests.push(url);
		}
	}
	if (message.method === "Log.entryAdded") {
		const entry = message.params?.entry;
		if (
			entry?.level === "error" &&
			typeof entry.text === "string" &&
			/Content Security Policy|Refused to/i.test(entry.text)
		) {
			contentSecurityPolicyErrors.push(entry.text);
		}
	}
	if (!message.id) return;
	const callback = pending.get(message.id);
	if (!callback) return;
	pending.delete(message.id);
	if (message.error) callback.reject(new Error(message.error.message));
	else callback.resolve(message);
});

function send(
	method: string,
	params: Record<string, unknown> = {},
): Promise<CdpResult> {
	const id = nextId++;
	socket.send(JSON.stringify({ id, method, params }));
	return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

async function evaluate<T>(expression: string): Promise<T> {
	const response = await send("Runtime.evaluate", {
		expression,
		returnByValue: true,
		awaitPromise: true,
	});
	if (response.exceptionDetails) {
		throw new Error(
			`Browser evaluation failed: ${JSON.stringify(response.exceptionDetails)}`,
		);
	}
	return response.result?.result?.value as T;
}

async function waitForCondition(
	expression: string,
	attempts = 200,
): Promise<boolean> {
	for (let attempt = 0; attempt < attempts; attempt += 1) {
		if (await evaluate<boolean>(expression)) return true;
		await wait(50);
	}
	return false;
}

async function setViewport(width: number, height: number): Promise<void> {
	await send("Emulation.setDeviceMetricsOverride", {
		width,
		height,
		deviceScaleFactor: 1,
		mobile: width <= 640,
	});
	await wait(100);
}

async function setColorScheme(scheme: "light" | "dark"): Promise<void> {
	await send("Emulation.setEmulatedMedia", {
		media: "screen",
		features: [{ name: "prefers-color-scheme", value: scheme }],
	});
	await wait(100);
}

async function pressKey(key: string, code = key): Promise<void> {
	const virtualKeyCodes: Record<string, number> = {
		ArrowLeft: 37,
		ArrowRight: 39,
		End: 35,
		Enter: 13,
		Escape: 27,
		Home: 36,
		" ": 32,
	};
	const windowsVirtualKeyCode = virtualKeyCodes[key];
	await send("Input.dispatchKeyEvent", {
		type: "rawKeyDown",
		key,
		code,
		windowsVirtualKeyCode,
	});
	await send("Input.dispatchKeyEvent", {
		type: "keyUp",
		key,
		code,
		windowsVirtualKeyCode,
	});
}

async function switchPanel(
	id: (typeof panelIds)[number],
	expectedVegaCharts: number,
): Promise<number> {
	const result = await evaluate<{ elapsedMs: number; ready: boolean }>(`(async () => {
		const id = ${JSON.stringify(id)};
		const expected = ${expectedVegaCharts};
		const tab = [...document.querySelectorAll('[role="tab"]')].find((item) =>
			item.getAttribute('aria-controls')?.endsWith('-panel-' + id));
		if (!tab) return {elapsedMs: -1, ready: false};
		const started = performance.now();
		tab.click();
		for (let attempt = 0; attempt < 400; attempt += 1) {
			const active = document.querySelector('[role="tabpanel"]:not([hidden])');
			const activeId = active?.id.endsWith('-panel-' + id) ?? false;
			const svgCount = active?.querySelectorAll('.vega-chart svg').length ?? -1;
			const errors = active?.querySelectorAll('.chart-render-error').length ?? -1;
			if (activeId && svgCount === expected && errors === 0) {
				await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				return {elapsedMs: performance.now() - started, ready: true};
			}
			await new Promise((resolve) => setTimeout(resolve, 25));
		}
		return {elapsedMs: performance.now() - started, ready: false};
	})()`);
	assert(result.ready, `panel ${id} did not settle with ${expectedVegaCharts} Vega charts`);
	return result.elapsedMs;
}

async function activePanelId(): Promise<string> {
	return evaluate<string>(`(() => {
		const panel = document.querySelector('[role="tabpanel"]:not([hidden])');
		return panel?.id.split('-panel-').at(-1) ?? '';
	})()`);
}

async function runAxe(label: string): Promise<void> {
	const violations = await evaluate<
		Array<{
			id: string;
			impact: string | null;
			nodes: number;
			targets: Array<{
				target: string[];
				color: string;
				background: string;
				cardBackground: string;
				rootBackground: string;
				bodyBackground: string;
				bodyTheme: string;
			}>;
		}>
	>(`axe.run(document, { resultTypes: ['violations'] }).then((result) =>
		result.violations
			.filter((violation) => ['critical', 'serious'].includes(violation.impact))
			.map((violation) => ({
				id: violation.id,
				impact: violation.impact,
				nodes: violation.nodes.length,
				targets: violation.nodes.slice(0, 12).map((node) => {
					const element = document.querySelector(node.target[0]);
					const style = element ? getComputedStyle(element) : null;
					return {
						target: node.target,
						color: style?.color ?? '',
						background: style?.backgroundColor ?? '',
						cardBackground: element?.closest('.card') ? getComputedStyle(element.closest('.card')).backgroundColor : '',
						rootBackground: getComputedStyle(document.querySelector('.agent-ui-render')).backgroundColor,
						bodyBackground: getComputedStyle(document.body).backgroundColor,
						bodyTheme: document.body.dataset.theme ?? ''
					};
				})
			})))`);
	assert(
		violations.length === 0,
		`${label} serious accessibility violations: ${JSON.stringify(violations)}`,
	);
}

async function saveScreenshot(name: string): Promise<void> {
	if (!screenshotDirectory) return;
	const response = await send("Page.captureScreenshot", {
		format: "png",
		fromSurface: true,
		captureBeyondViewport: false,
	});
	const data = response.result?.data;
	assert(data, `Chrome did not return ${name} screenshot data`);
	const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
	const expectedEnd = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
	assert(
		bytes.slice(0, 8).every((value, index) => value === [137, 80, 78, 71, 13, 10, 26, 10][index]) &&
			bytes.slice(-12).every((value, index) => value === expectedEnd[index]),
		`${name} screenshot is incomplete`,
	);
	await scriptGlobals.Bun.write(`${screenshotDirectory}/${name}`, bytes);
}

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
assert(JSON.stringify(initial.labels) === JSON.stringify(panelLabels), "v3 panel labels changed");
assert(initial.headings[0] === "Executive overview", "initial v3 heading is incorrect");
assert(initial.headings.slice(1).every((heading) => heading === ""), "inactive panel content mounted");
assert(initial.selected.filter((value) => value === "true").length === 1, "one tab must be selected");
assert(initial.tabIndexes.filter((value) => value === 0).length === 1, "one tab must be tabbable");
assert(initial.mountedPanelContents === 1, "only active panel content should mount");
assert(initial.theme === "executive-clean", `system light theme mismatch: ${initial.theme}`);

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
assert(directFragment.activeId === "latency", "direct fragment selected wrong panel");
assert(directFragment.heading === "Synthetic latency", "direct fragment heading mismatch");
assert(directFragment.mounted === 1 && directFragment.hiddenContents === 0, "direct fragment mounted hidden content");

const historyLength = await evaluate<number>("history.length");
await switchPanel("throughput", 2);
assert((await activePanelId()) === "throughput", "throughput panel did not activate");
assert(
	await evaluate<string>("location.hash") === "#panel=throughput",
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

await switchPanel("executive", 0);
await evaluate<void>(`document.querySelector('[role="tab"][aria-selected="true"]').focus()`);
await pressKey("ArrowRight");
assert(
	await waitForCondition("location.hash === '#panel=adoption'"),
	"ArrowRight did not activate Adoption",
);
assert(
	await evaluate<string>("document.activeElement?.textContent.trim()") === "Adoption",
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

await evaluate<void>("document.querySelector('.panel-heading .methodology-trigger').click()");
assert(
	await waitForCondition(`(() => {
		const trigger = document.querySelector('.panel-heading .methodology-trigger');
		return trigger?.getAttribute('aria-expanded') === 'true' &&
			Boolean(document.getElementById(trigger.getAttribute('aria-controls')));
	})()`),
	"methodology click did not open a mounted target",
);
await evaluate<void>("document.querySelector('.panel-heading .methodology-trigger').click()");
assert(
	await waitForCondition(
		"document.querySelector('.panel-heading .methodology-trigger')?.getAttribute('aria-expanded') === 'false'",
	),
	"methodology click did not close disclosure",
);
await evaluate<void>("document.querySelector('.panel-heading .methodology-trigger').focus()");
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
const disclosureClosed = await evaluate<{ expanded: string | null; focused: boolean }>(`(() => {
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
assert(beforeTheme.svgs === 2 && afterTheme.svgs === 2, "theme changed mounted chart count");
assert(beforeTheme.color !== afterTheme.color, "theme did not recolor Vega axis text");
await setColorScheme("dark");
await setColorScheme("light");
assert(
	await evaluate<string>("document.querySelector('.agent-ui-render')?.dataset.theme") ===
		"technical-dark",
	"manual theme should stop following system preference",
);
await evaluate<void>("document.querySelector('.theme-toggle').click()");
assert(
	await waitForCondition(
		"document.querySelector('.agent-ui-render')?.dataset.theme === 'executive-clean'",
	),
	"manual light theme did not restore",
);

const axeSource = await readModuleFile(
	"../renderer-vue/node_modules/axe-core/axe.min.js",
	"axe-core runtime",
);
await evaluate<void>(axeSource);
await setViewport(1600, 1800);
await switchPanel("executive", 0);
await runAxe("v3 light desktop");
await evaluate<void>("document.querySelector('.theme-toggle').click()");
assert(
	await waitForCondition(
		"document.querySelector('.agent-ui-render')?.dataset.theme === 'technical-dark'",
	),
	"dark theme did not activate before axe",
);
await wait(250);
await runAxe("v3 dark desktop");
await evaluate<void>("document.querySelector('.theme-toggle').click()");
await setViewport(390, 844);
const mobile = await evaluate<{
	tabDisplay: string;
	selectDisplay: string;
	label: string;
	viewportWidth: number;
	pageWidth: number;
	controlHeight: number;
}>(`(() => {
	const select = document.querySelector('.report-panel-select');
	select.value = 'segments';
	select.dispatchEvent(new Event('change', {bubbles: true}));
	return {
		tabDisplay: getComputedStyle(document.querySelector('.report-tablist')).display,
		selectDisplay: getComputedStyle(document.querySelector('.report-panel-select-wrap')).display,
		label: document.querySelector('label[for="' + select.id + '"]')?.textContent.trim() ?? '',
		viewportWidth: document.documentElement.clientWidth,
		pageWidth: document.documentElement.scrollWidth,
		controlHeight: select.getBoundingClientRect().height
	};
})()`);
assert(
	await waitForCondition("location.hash === '#panel=segments'"),
	"mobile select did not activate Segments",
);
assert(mobile.tabDisplay === "none", "desktop tabs remained visible on mobile");
assert(mobile.selectDisplay !== "none", "mobile select remained hidden");
assert(mobile.label === "Report section", "mobile select lost its visible label");
assert(mobile.controlHeight >= 44, `mobile selector is only ${mobile.controlHeight}px tall`);
assert(
	mobile.pageWidth <= mobile.viewportWidth,
	`v3 mobile page overflowed ${mobile.pageWidth}/${mobile.viewportWidth}px`,
);
await wait(250);
await runAxe("v3 light mobile");

await setViewport(1600, 1800);
await evaluate<void>(`(() => {
	const tracker = {resizeObservers: 0, globalListeners: 0};
	const NativeResizeObserver = window.ResizeObserver;
	window.ResizeObserver = class TrackedResizeObserver extends NativeResizeObserver {
		constructor(callback) {
			super(callback);
			this.agentActive = false;
		}
		observe(target, options) {
			if (!this.agentActive) {
				this.agentActive = true;
				tracker.resizeObservers += 1;
			}
			return super.observe(target, options);
		}
		disconnect() {
			if (this.agentActive) {
				this.agentActive = false;
				tracker.resizeObservers -= 1;
			}
			return super.disconnect();
		}
	};
	const registrations = new WeakMap();
	const nativeAdd = EventTarget.prototype.addEventListener;
	const nativeRemove = EventTarget.prototype.removeEventListener;
	const capture = (options) => typeof options === 'boolean' ? options : Boolean(options?.capture);
	EventTarget.prototype.addEventListener = function(type, listener, options) {
		if ((this === window || this === document) && listener) {
			let targetRegistrations = registrations.get(this);
			if (!targetRegistrations) {
				targetRegistrations = new Map();
				registrations.set(this, targetRegistrations);
			}
			const key = type + ':' + capture(options);
			let listeners = targetRegistrations.get(key);
			if (!listeners) {
				listeners = new Set();
				targetRegistrations.set(key, listeners);
			}
			if (!listeners.has(listener)) {
				listeners.add(listener);
				tracker.globalListeners += 1;
			}
		}
		return nativeAdd.call(this, type, listener, options);
	};
	EventTarget.prototype.removeEventListener = function(type, listener, options) {
		if ((this === window || this === document) && listener) {
			const listeners = registrations.get(this)?.get(type + ':' + capture(options));
			if (listeners?.delete(listener)) tracker.globalListeners -= 1;
		}
		return nativeRemove.call(this, type, listener, options);
	};
	window.__agentV3ResourceTracker = tracker;
})()`);
await switchPanel("throughput", 2);
await switchPanel("latency", 2);
const resourceBaseline = await evaluate<{
	resizeObservers: number;
	globalListeners: number;
	svgs: number;
}>(`(() => ({
	...window.__agentV3ResourceTracker,
	svgs: document.querySelectorAll('[role="tabpanel"]:not([hidden]) .vega-chart svg').length
}))()`);
for (let index = 0; index < 100; index += 1) {
	if (index % 2 === 0) await switchPanel("throughput", 2);
	else await switchPanel("latency", 2);
}
const resourceFinal = await evaluate<{
	resizeObservers: number;
	globalListeners: number;
	svgs: number;
	errors: number;
}>(`(() => ({
	...window.__agentV3ResourceTracker,
	svgs: document.querySelectorAll('[role="tabpanel"]:not([hidden]) .vega-chart svg').length,
	errors: document.querySelectorAll('.chart-render-error').length
}))()`);
assert(
	resourceFinal.resizeObservers === resourceBaseline.resizeObservers,
	`ResizeObserver growth after 100 switches: ${resourceBaseline.resizeObservers} -> ${resourceFinal.resizeObservers}`,
);
assert(
	resourceFinal.globalListeners === resourceBaseline.globalListeners,
	`global listener growth after 100 switches: ${resourceBaseline.globalListeners} -> ${resourceFinal.globalListeners}`,
);
assert(
	resourceFinal.svgs === resourceBaseline.svgs && resourceFinal.errors === 0,
	`Vega view growth after 100 switches: ${resourceBaseline.svgs} -> ${resourceFinal.svgs}`,
);

if (screenshotDirectory) {
	await setViewport(1600, 1800);
	await switchPanel("executive", 0);
	if (
		(await evaluate<string>(
			"document.querySelector('.agent-ui-render')?.dataset.theme",
		)) !== "executive-clean"
	) {
		await evaluate<void>("document.querySelector('.theme-toggle').click()");
		await waitForCondition(
			"document.querySelector('.agent-ui-render')?.dataset.theme === 'executive-clean'",
		);
	}
	await evaluate<void>("window.scrollTo(0, 0)");
	await wait(300);
	await saveScreenshot("v3-tabbed-fleet-light.png");
	await evaluate<void>("document.querySelector('.theme-toggle').click()");
	await waitForCondition(
		"document.querySelector('.agent-ui-render')?.dataset.theme === 'technical-dark'",
	);
	await wait(300);
	await saveScreenshot("v3-tabbed-fleet-dark.png");
	await evaluate<void>("document.querySelector('.theme-toggle').click()");
	await setViewport(390, 844);
	await evaluate<void>(
		"document.querySelector('.report-panel-select-wrap').scrollIntoView({block: 'start'})",
	);
	await wait(300);
	await saveScreenshot("v3-tabbed-fleet-mobile.png");
}

assert(
	externalRequests.length === 0,
	`v3 report attempted external requests: ${externalRequests.join(", ")}`,
);
assert(
	contentSecurityPolicyErrors.length === 0,
	`v3 report violated CSP: ${contentSecurityPolicyErrors.join(" | ")}`,
);
scriptGlobals.process.stdout.write(
	`v3 interaction smoke OK: startup ${startupMs}/${startupBudgetMs} ms, legacy switch ${Math.round(legacySwitchMs)}/${legacySwitchBudgetMs} ms, advanced switch ${Math.round(advancedSwitchMs)}/${advancedSwitchBudgetMs} ms, 11 panels, axe light/dark/mobile, CSP, no-network, 100-switch cleanup${screenshotDirectory ? ", screenshots" : ""}\n`,
);
socket.close();
