import { describe, expect, it } from "vitest";

import {
	semanticToneForText,
	statusBadgeToneForText,
} from "../src/format.js";

describe("semantic status formatting", () => {
	it.each([
		["Critical outage", "critical"],
		["Recovery failed", "error"],
		["Pending retry", "warning"],
		["Healthy", "success"],
		["Baseline", "info"],
		["unknown", "muted"],
	] as const)("maps %s to %s", (value, tone) => {
		expect(semanticToneForText(value)).toBe(tone);
	});

	it("keeps badges short unless the column is status-like", () => {
		const longStatus = "The deployment is complete after all validation gates";
		expect(statusBadgeToneForText(longStatus)).toBeUndefined();
		expect(statusBadgeToneForText(longStatus, "deployment_status")).toBe(
			"success",
		);
	});

	it("ignores empty and em-dash placeholders", () => {
		expect(semanticToneForText("  ")).toBeUndefined();
		expect(semanticToneForText("—")).toBeUndefined();
	});
});
