import { assert, wait } from "./cdp-smoke.ts";
import type { V3SmokeDriver } from "./v3-smoke-driver.ts";
import { readModuleFile } from "./v3-smoke-driver.ts";

export async function auditV3Accessibility(
	driver: V3SmokeDriver,
): Promise<void> {
	const { session, bun, setViewport, switchPanel, runAxe } = driver;
	const { evaluate, waitForCondition } = session;

	const axeSource = await readModuleFile(
		bun,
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
	assert(
		mobile.tabDisplay === "none",
		"desktop tabs remained visible on mobile",
	);
	assert(mobile.selectDisplay !== "none", "mobile select remained hidden");
	assert(
		mobile.label === "Report section",
		"mobile select lost its visible label",
	);
	assert(
		mobile.controlHeight >= 44,
		`mobile selector is only ${mobile.controlHeight}px tall`,
	);
	assert(
		mobile.pageWidth <= mobile.viewportWidth,
		`v3 mobile page overflowed ${mobile.pageWidth}/${mobile.viewportWidth}px`,
	);
	await wait(250);
	await runAxe("v3 light mobile");
}

export async function auditV3ResourceCleanup(
	driver: V3SmokeDriver,
): Promise<void> {
	const { session, setViewport, switchPanel } = driver;
	const { evaluate } = session;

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
}

export async function captureV3Screenshots(
	driver: V3SmokeDriver,
): Promise<void> {
	const {
		session,
		screenshotDirectory,
		setViewport,
		switchPanel,
		saveScreenshot,
	} = driver;
	const { evaluate, waitForCondition } = session;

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
}
