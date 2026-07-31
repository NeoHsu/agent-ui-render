import { assert, type CdpSession, wait } from "./cdp-smoke.ts";

export type BunRuntime = {
	file: (path: string | URL) => { text: () => Promise<string> };
	write: (path: string, data: Uint8Array) => Promise<number>;
};

export const panelIds = [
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
export type PanelId = (typeof panelIds)[number];

export const panelLabels = [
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

export const panelHeadings = [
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

export async function readFileUrl(
	bun: BunRuntime,
	url: string,
	label: string,
): Promise<string> {
	try {
		return await bun.file(new URL(url)).text();
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`Unable to read ${label}: ${detail}`);
	}
}

export async function readModuleFile(
	bun: BunRuntime,
	relativePath: string,
	label: string,
): Promise<string> {
	try {
		const url = new URL(relativePath, import.meta.url);
		return await bun.file(url).text();
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		throw new Error(`Unable to read ${label}: ${detail}`);
	}
}

export type V3SmokeDriver = ReturnType<typeof createV3SmokeDriver>;

export function createV3SmokeDriver(
	session: CdpSession,
	bun: BunRuntime,
	screenshotDirectory?: string,
) {
	async function setViewport(width: number, height: number): Promise<void> {
		await session.send("Emulation.setDeviceMetricsOverride", {
			width,
			height,
			deviceScaleFactor: 1,
			mobile: width <= 640,
		});
		await wait(100);
	}

	async function setColorScheme(scheme: "light" | "dark"): Promise<void> {
		await session.send("Emulation.setEmulatedMedia", {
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
		await session.send("Input.dispatchKeyEvent", {
			type: "rawKeyDown",
			key,
			code,
			windowsVirtualKeyCode,
		});
		await session.send("Input.dispatchKeyEvent", {
			type: "keyUp",
			key,
			code,
			windowsVirtualKeyCode,
		});
	}

	async function switchPanel(
		id: PanelId,
		expectedVegaCharts: number,
	): Promise<number> {
		const result = await session.evaluate<{
			elapsedMs: number;
			ready: boolean;
		}>(
			`(async () => {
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
	})()`,
		);
		assert(
			result.ready,
			`panel ${id} did not settle with ${expectedVegaCharts} Vega charts`,
		);
		return result.elapsedMs;
	}

	async function activePanelId(): Promise<string> {
		return session.evaluate<string>(`(() => {
		const panel = document.querySelector('[role="tabpanel"]:not([hidden])');
		return panel?.id.split('-panel-').at(-1) ?? '';
	})()`);
	}

	async function runAxe(label: string): Promise<void> {
		const violations = await session.evaluate<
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
		const bytes = await session.captureScreenshot();
		const expectedEnd = [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
		assert(
			bytes
				.slice(0, 8)
				.every(
					(value, index) => value === [137, 80, 78, 71, 13, 10, 26, 10][index],
				) &&
				bytes.slice(-12).every((value, index) => value === expectedEnd[index]),
			`${name} screenshot is incomplete`,
		);
		await bun.write(`${screenshotDirectory}/${name}`, bytes);
	}

	return {
		session,
		bun,
		screenshotDirectory,
		setViewport,
		setColorScheme,
		pressKey,
		switchPanel,
		activePanelId,
		runAxe,
		saveScreenshot,
	};
}
