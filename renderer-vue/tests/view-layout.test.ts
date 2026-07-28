import { describe, expect, it } from "vitest";
import type { ViewIntent } from "../src/types.js";
import { resolveViewLayout } from "../src/view-layout.js";

function view(overrides: Partial<ViewIntent> = {}): ViewIntent {
	return { intent: "comparison", data: "results", ...overrides };
}

describe("resolveViewLayout", () => {
	it("honors renderer-validated explicit spans", () => {
		expect(resolveViewLayout(view({ layout: "full" }), [])).toBe("full");
		expect(resolveViewLayout(view({ layout: "half" }), [])).toBe("half");
	});

	it("keeps records and dense advanced families full width in auto mode", () => {
		expect(
			resolveViewLayout(view({ intent: "precise_records" }), []),
		).toBe("full");
		expect(
			resolveViewLayout(
				view({ intent: "chart", chart: "parallel-coordinates" }),
				[],
			),
		).toBe("full");
	});

	it("uses the legacy split heuristic for eligible auto views", () => {
		const splitViews = [view(), view({ data: "other" })];
		expect(resolveViewLayout(splitViews[0] as ViewIntent, splitViews)).toBe(
			"half",
		);
		expect(resolveViewLayout(splitViews[1] as ViewIntent, splitViews)).toBe(
			"half",
		);

		const trendViews = [view({ intent: "trend" }), view()];
		expect(resolveViewLayout(trendViews[1] as ViewIntent, trendViews)).toBe(
			"full",
		);
	});
});
