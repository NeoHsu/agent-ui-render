import { promises as fs } from "node:fs";
import { gzipSync } from "node:zlib";

type AssetBudget = {
	fileName: string;
	rawEnvironment: string;
	rawFallback: number;
	gzipEnvironment: string;
	gzipFallback: number;
};

const assetBudgets: AssetBudget[] = [
	{
		fileName: "renderer.js",
		rawEnvironment: "RENDERER_JS_RAW_BUDGET_BYTES",
		rawFallback: 1_000_000,
		gzipEnvironment: "RENDERER_JS_GZIP_BUDGET_BYTES",
		gzipFallback: 350_000,
	},
	{
		fileName: "renderer-lite.js",
		rawEnvironment: "RENDERER_LITE_JS_RAW_BUDGET_BYTES",
		rawFallback: 125_000,
		gzipEnvironment: "RENDERER_LITE_JS_GZIP_BUDGET_BYTES",
		gzipFallback: 45_000,
	},
];

function budgetFromEnvironment(name: string, fallback: number): number {
	const value = process.env[name];
	if (value === undefined) return fallback;
	const parsed = Number(value);
	if (!Number.isSafeInteger(parsed) || parsed <= 0) {
		throw new Error(
			`${name} must be a positive integer, got ${JSON.stringify(value)}`,
		);
	}
	return parsed;
}

async function checkAsset(budget: AssetBudget): Promise<string> {
	const rawBudget = budgetFromEnvironment(
		budget.rawEnvironment,
		budget.rawFallback,
	);
	const gzipBudget = budgetFromEnvironment(
		budget.gzipEnvironment,
		budget.gzipFallback,
	);
	const renderer = await fs.readFile(
		new URL(`../generated/${budget.fileName}`, import.meta.url),
	);
	const rawBytes = renderer.byteLength;
	const gzipBytes = gzipSync(renderer, { level: 9 }).byteLength;
	const failures: string[] = [];
	if (rawBytes > rawBudget) {
		failures.push(`raw ${rawBytes} bytes exceeds ${rawBudget}`);
	}
	if (gzipBytes > gzipBudget) {
		failures.push(`gzip ${gzipBytes} bytes exceeds ${gzipBudget}`);
	}
	if (failures.length > 0) {
		throw new Error(
			`${budget.fileName} performance budget failed: ${failures.join("; ")}`,
		);
	}
	return `${budget.fileName} budget OK: raw ${rawBytes}/${rawBudget} bytes, gzip ${gzipBytes}/${gzipBudget} bytes`;
}

const results = await Promise.all(assetBudgets.map(checkAsset));
process.stdout.write(`${results.join("\n")}\n`);
