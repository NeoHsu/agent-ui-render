import { assert, type CdpSession, wait } from "./cdp-smoke.ts";

type SaveScreenshot = (
	name:
		| "tooltip"
		| "clickSelection"
		| "legendSelection"
		| "brushSelection"
		| "zoom"
		| "zoomControls",
) => Promise<void>;

export async function runV2ChartInteractions(
	session: CdpSession,
	saveScreenshot: SaveScreenshot,
): Promise<void> {
	const { send, evaluate } = session;
	async function pressKey(key: string, code = key): Promise<void> {
		await send("Input.dispatchKeyEvent", { type: "keyDown", key, code });
		await send("Input.dispatchKeyEvent", { type: "keyUp", key, code });
	}

	const tooltipPoint = await evaluate<{ x: number; y: number }>(`(() => {
	const mark = document.querySelector('.vega-chart g.mark-symbol.role-mark > [role="graphics-symbol"]');
	const rect = mark.getBoundingClientRect();
	window.scrollTo(0, Math.max(0, rect.top + window.scrollY - 260));
	const next = mark.getBoundingClientRect();
	return {x: next.left + next.width / 2, y: next.top + next.height / 2};
})()`);
	await send("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: tooltipPoint.x,
		y: tooltipPoint.y,
	});
	await wait(400);
	const tooltipState = await evaluate<{
		text: string;
		header: boolean;
		swatch: boolean;
	}>(`(() => {
	const tooltip = document.querySelector('.chart-tooltip');
	return {
		text: tooltip?.textContent?.trim() || '',
		header: Boolean(tooltip?.querySelector('.chart-tooltip-header')),
		swatch: Boolean(tooltip?.querySelector('.chart-tooltip-swatch'))
	};
})()`);
	assert(
		tooltipState.text.includes("Value") &&
			tooltipState.header &&
			tooltipState.swatch,
		"pointer hover should display a structured tooltip with a series swatch",
	);
	await saveScreenshot("tooltip");

	await evaluate<void>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Grouped Bar');
	card.querySelector('g.role-mark > [role="graphics-symbol"]').focus();
})()`);
	await pressKey("Enter");
	await wait(400);
	const selectedBars = await evaluate<{
		dimmed: number;
		active: boolean;
	}>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Grouped Bar');
	return {
		dimmed: [...card.querySelectorAll('g.role-mark > [role="graphics-symbol"]')].filter((item) => item.getAttribute('opacity') === '0.4').length,
		active: card.querySelector('.chart-interaction-bar')?.dataset.active === 'true' && !card.querySelector('.chart-reset-button')?.disabled
	};
})()`);
	assert(
		selectedBars.dimmed > 0 && selectedBars.active,
		"keyboard Enter should activate selection controls and dim peers",
	);
	await saveScreenshot("clickSelection");
	await evaluate<void>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Grouped Bar');
	card.querySelector('.chart-reset-button').click();
})()`);
	await wait(500);
	const resetBars = await evaluate<{
		dimmed: number;
		active: boolean;
	}>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Grouped Bar');
	return {
		dimmed: [...card.querySelectorAll('g.role-mark > [role="graphics-symbol"]')].filter((item) => item.getAttribute('opacity') === '0.4').length,
		active: card.querySelector('.chart-interaction-bar')?.dataset.active === 'true'
	};
})()`);
	assert(
		resetBars.dimmed === 0 && !resetBars.active,
		"Reset should clear click selection and control state",
	);

	await evaluate<void>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Density');
	card.querySelector('g.role-legend-symbol > [role="graphics-symbol"]').focus();
})()`);
	await pressKey("Enter");
	await wait(400);
	const legendDimmed = await evaluate<number>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Density');
	return [...card.querySelectorAll('g.role-mark > [role="graphics-symbol"]')].filter((item) => item.getAttribute('opacity') === '0.4').length;
})()`);
	assert(legendDimmed > 0, "legend selection should dim unselected series");
	await saveScreenshot("legendSelection");

	const brush = await evaluate<{
		x1: number;
		y1: number;
		x2: number;
		y2: number;
	}>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Brush Scatter');
	const plot = card.querySelector('g.mark-symbol.role-mark');
	const rect = plot.getBoundingClientRect();
	window.scrollTo(0, Math.max(0, rect.top + window.scrollY - 260));
	const next = plot.getBoundingClientRect();
	return {x1: next.left + 2, y1: next.top + 2, x2: next.left + next.width * 0.55, y2: next.top + next.height * 0.55};
})()`);
	await send("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: brush.x1,
		y: brush.y1,
	});
	await send("Input.dispatchMouseEvent", {
		type: "mousePressed",
		x: brush.x1,
		y: brush.y1,
		button: "left",
		buttons: 1,
		clickCount: 1,
	});
	await send("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: brush.x2,
		y: brush.y2,
		button: "left",
		buttons: 1,
	});
	await send("Input.dispatchMouseEvent", {
		type: "mouseReleased",
		x: brush.x2,
		y: brush.y2,
		button: "left",
		buttons: 0,
		clickCount: 1,
	});
	await wait(400);
	const brushState = await evaluate<{ dimmed: number; total: number }>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Brush Scatter');
	const marks = [...card.querySelectorAll('g.role-mark > [role="graphics-symbol"]')];
	return {dimmed: marks.filter((item) => item.getAttribute('opacity') === '0.4').length, total: marks.length};
})()`);
	assert(
		brushState.dimmed > 0 && brushState.dimmed < brushState.total,
		"brush should retain selected marks and dim peers",
	);
	await saveScreenshot("brushSelection");

	const zoom = await evaluate<{
		x1: number;
		y1: number;
		x2: number;
		y2: number;
	}>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Zoomable Line');
	const plot = card.querySelector('g.mark-line.role-mark');
	const rect = plot.getBoundingClientRect();
	window.scrollTo(0, Math.max(0, rect.top + window.scrollY - 260));
	const next = plot.getBoundingClientRect();
	return {x1: next.left + next.width * 0.15, y1: next.top + next.height * 0.15, x2: next.left + next.width * 0.75, y2: next.top + next.height * 0.75};
})()`);
	await send("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: zoom.x1,
		y: zoom.y1,
	});
	await send("Input.dispatchMouseEvent", {
		type: "mousePressed",
		x: zoom.x1,
		y: zoom.y1,
		button: "left",
		buttons: 1,
		clickCount: 1,
	});
	await send("Input.dispatchMouseEvent", {
		type: "mouseMoved",
		x: zoom.x2,
		y: zoom.y2,
		button: "left",
		buttons: 1,
	});
	await send("Input.dispatchMouseEvent", {
		type: "mouseReleased",
		x: zoom.x2,
		y: zoom.y2,
		button: "left",
		buttons: 0,
		clickCount: 1,
	});
	await wait(400);
	const zoomBrush = await evaluate<string>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Zoomable Line');
	return card.querySelector('g.agent_zoom_brush > path').getAttribute('d');
})()`);
	assert(
		zoomBrush !== "M0,0h0v0h0Z",
		"zoom drag should create a bound scale interval",
	);
	await saveScreenshot("zoom");
	await evaluate<void>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Zoomable Line');
	card.querySelector('.chart-reset-button').click();
})()`);
	await wait(600);
	const resetZoomBrush = await evaluate<string>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Zoomable Line');
	return card.querySelector('g.agent_zoom_brush > path').getAttribute('d');
})()`);
	assert(
		resetZoomBrush === "M0,0h0v0h0Z",
		"Reset should clear the zoom interval",
	);
	await evaluate<void>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Zoomable Line');
	card.querySelector('.chart-icon-button[aria-label="Zoom in"]').click();
})()`);
	await wait(500);
	const programmaticZoomResult = await evaluate<{
		brush: string;
		active: boolean;
	}>(`(() => {
	const card = [...document.querySelectorAll('.view-card')].find((item) => item.querySelector('h2')?.textContent.trim() === 'Zoomable Line');
	return {
		brush: card.querySelector('g.agent_zoom_brush > path').getAttribute('d'),
		active: card.querySelector('.chart-interaction-bar')?.dataset.active === 'true'
	};
})()`);
	assert(
		programmaticZoomResult.brush !== "M0,0h0v0h0Z" &&
			programmaticZoomResult.active,
		"zoom controls should create an interval and activate reset state",
	);
	await saveScreenshot("zoomControls");
}
