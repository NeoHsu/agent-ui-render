import type { V3SmokeDriver } from "./v3-smoke-driver.ts";
import {
	auditV3DirectNavigation,
	auditV3KeyboardNavigation,
	auditV3ThemeSwitching,
	startV3Report,
} from "./v3-smoke-navigation-scenarios.ts";

export type V3NavigationTimings = {
	startupMs: number;
	legacySwitchMs: number;
	advancedSwitchMs: number;
};

export async function runV3Navigation(
	driver: V3SmokeDriver,
	options: {
		richHtmlUrl: string;
		startupBudgetMs: number;
		legacySwitchBudgetMs: number;
		advancedSwitchBudgetMs: number;
	},
): Promise<V3NavigationTimings> {
	const startupMs = await startV3Report(
		driver,
		options.richHtmlUrl,
		options.startupBudgetMs,
	);
	const switching = await auditV3DirectNavigation(
		driver,
		options.richHtmlUrl,
		options.legacySwitchBudgetMs,
		options.advancedSwitchBudgetMs,
	);
	await auditV3KeyboardNavigation(driver);
	await auditV3ThemeSwitching(driver);
	return { startupMs, ...switching };
}
