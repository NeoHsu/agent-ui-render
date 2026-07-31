import { promises as fs } from "node:fs";

import { assert, connectCdp } from "./cdp-smoke.ts";
import { auditV2Page, auditV2ResponsiveAndLite } from "./v2-smoke-audit.ts";
import { runV2ChartInteractions } from "./v2-smoke-interactions.ts";

const port = Number(process.argv[2]);
const startupBudgetMs = Number(process.argv[3]);
const liteHtmlUrl = process.argv[4];
const captureScreenshots = process.argv[5] === "capture";
if (
	!Number.isInteger(port) ||
	port <= 0 ||
	!Number.isInteger(startupBudgetMs) ||
	startupBudgetMs <= 0 ||
	!liteHtmlUrl?.startsWith("file:")
) {
	throw new Error(
		"Usage: bun scripts/interaction-smoke.ts <remote-debugging-port> <startup-budget-ms> <lite-html-file-url> [capture]",
	);
}

const session = await connectCdp(
	port,
	(target) =>
		target.type === "page" && Boolean(target.url?.startsWith("file:")),
);
const screenshotPaths = {
	tooltip: "target/visual-smoke/interactions/01-tooltip.png",
	clickSelection: "target/visual-smoke/interactions/02-click-selection.png",
	legendSelection: "target/visual-smoke/interactions/03-legend-selection.png",
	brushSelection: "target/visual-smoke/interactions/04-brush-selection.png",
	zoom: "target/visual-smoke/interactions/05-zoom.png",
	zoomControls: "target/visual-smoke/interactions/06-zoom-controls.png",
} as const;

async function saveScreenshot(
	name: keyof typeof screenshotPaths,
): Promise<void> {
	if (!captureScreenshots) return;
	await fs.writeFile(screenshotPaths[name], await session.captureScreenshot());
}

if (captureScreenshots) {
	await fs.mkdir("target/visual-smoke/interactions", { recursive: true });
}

await session.send("Page.enable");
await session.send("Network.enable");
await session.send("Log.enable");

try {
	const browserStartupMs = await auditV2Page(session, startupBudgetMs);
	await runV2ChartInteractions(session, saveScreenshot);
	await auditV2ResponsiveAndLite(session, liteHtmlUrl);
	assert(
		session.externalRequests.length === 0,
		`rich HTML attempted external network requests: ${session.externalRequests.join(", ")}`,
	);
	assert(
		session.contentSecurityPolicyErrors.length === 0,
		`rich HTML violated its CSP: ${session.contentSecurityPolicyErrors.join(" | ")}`,
	);
	process.stdout.write(
		`interaction smoke OK: startup ${browserStartupMs}/${startupBudgetMs} ms, CSP, accessibility, no-network, lite bundle, long-text layout, tooltip, keyboard, click, reset, legend, brush, zoom\n`,
	);
} finally {
	session.close();
}
