import { assert, connectCdp } from "./cdp-smoke.ts";
import { type BunRuntime, createV3SmokeDriver } from "./v3-smoke-driver.ts";
import { runV3Navigation } from "./v3-smoke-navigation.ts";
import {
	auditV3Accessibility,
	auditV3ResourceCleanup,
	captureV3Screenshots,
} from "./v3-smoke-quality.ts";
import { validateStaticV3Html } from "./v3-smoke-static.ts";

type ScriptGlobals = {
	Bun: BunRuntime;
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

await validateStaticV3Html(scriptGlobals.Bun, staticHtmlUrl);
const session = await connectCdp(port, (target) => target.type === "page", 200);
const driver = createV3SmokeDriver(
	session,
	scriptGlobals.Bun,
	screenshotDirectory,
);

try {
	const timings = await runV3Navigation(driver, {
		richHtmlUrl,
		startupBudgetMs,
		legacySwitchBudgetMs,
		advancedSwitchBudgetMs,
	});
	await auditV3Accessibility(driver);
	await auditV3ResourceCleanup(driver);
	await captureV3Screenshots(driver);
	assert(
		session.externalRequests.length === 0,
		`v3 report attempted external requests: ${session.externalRequests.join(", ")}`,
	);
	assert(
		session.contentSecurityPolicyErrors.length === 0,
		`v3 report violated CSP: ${session.contentSecurityPolicyErrors.join(" | ")}`,
	);
	scriptGlobals.process.stdout.write(
		`v3 interaction smoke OK: startup ${timings.startupMs}/${startupBudgetMs} ms, legacy switch ${Math.round(timings.legacySwitchMs)}/${legacySwitchBudgetMs} ms, advanced switch ${Math.round(timings.advancedSwitchMs)}/${advancedSwitchBudgetMs} ms, 11 panels, axe light/dark/mobile, CSP, no-network, 100-switch cleanup${screenshotDirectory ? ", screenshots" : ""}\n`,
	);
} finally {
	session.close();
}
