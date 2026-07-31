import { afterEach, describe, expect, it } from "vitest";
import { vegaTheme } from "../src/vega-theme.js";

afterEach(() => document.body.replaceChildren());

describe("Vega theme", () => {
	it("maps host CSS tokens and preserves safe fallbacks", () => {
		const element = document.createElement("div");
		element.style.fontFamily = "Agent Sans";
		element.style.setProperty("--agent-text", "#101820");
		element.style.setProperty("--agent-muted", "#536170");
		element.style.setProperty("--agent-primary", "#315efb");
		element.style.setProperty("--agent-chart-border", "#ccd3dd");
		element.style.setProperty("--agent-chart-bg", "#f8fafc");
		element.style.setProperty("--agent-series-1", "#112233");
		document.body.append(element);

		const theme = vegaTheme(element);
		expect(theme.font).toContain("Agent Sans");
		expect(theme).toMatchObject({
			background: "#f8fafc",
			axis: {
				gridColor: "#ccd3dd",
				labelColor: "#536170",
				titleColor: "#101820",
			},
			selection: {
				interval: {
					mark: { fill: "#315efb", stroke: "#315efb" },
				},
			},
		});
		expect(theme.range?.category).toEqual([
			"#112233",
			"#0891b2",
			"#7c3aed",
			"#ea580c",
			"#16a34a",
			"#dc2626",
		]);
	});
});
