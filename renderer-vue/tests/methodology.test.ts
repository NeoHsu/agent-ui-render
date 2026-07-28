import { afterEach, describe, expect, it } from "vitest";
import { type App, createApp, h, nextTick } from "vue";
import MethodologyDisclosure from "../src/components/MethodologyDisclosure.vue";

const activeApps: App[] = [];

function mountDisclosure(): HTMLElement {
	const host = document.createElement("div");
	document.body.append(host);
	const app = createApp({
		render: () =>
			h(MethodologyDisclosure, {
				label: "Forecast",
				content:
					'# Method\n\n<script>alert("unsafe")</script> [Source](https://example.com)',
				headingOffset: 2,
			}),
	});
	activeApps.push(app);
	app.mount(host);
	return host;
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
});

describe("MethodologyDisclosure", () => {
	it("keeps a safe mounted target with governed heading depth", () => {
		const host = mountDisclosure();
		const trigger = host.querySelector<HTMLButtonElement>("button");
		const target = host.querySelector<HTMLElement>("[role='region']");
		if (!trigger || !target) throw new Error("Disclosure did not mount");

		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(trigger.getAttribute("aria-controls")).toBe(target.id);
		expect(trigger.getAttribute("aria-label")).toBe(
			"Show methodology for Forecast",
		);
		expect(target.style.display).toBe("none");
		expect(target.querySelector("h3")?.textContent).toBe("Method");
		expect(target.querySelector("script")).toBeNull();
		expect(target.textContent).toContain('<script>alert("unsafe")</script>');
		expect(target.querySelector("a")?.getAttribute("rel")).toBe(
			"noopener noreferrer",
		);
	});

	it("opens by button and returns focus to its trigger on Escape", async () => {
		const host = mountDisclosure();
		const trigger = host.querySelector<HTMLButtonElement>("button");
		const target = host.querySelector<HTMLElement>("[role='region']");
		const link = host.querySelector<HTMLAnchorElement>("a");
		if (!trigger || !target || !link) throw new Error("Disclosure did not mount");

		trigger.click();
		await nextTick();
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		expect(trigger.getAttribute("aria-label")).toBe(
			"Hide methodology for Forecast",
		);
		expect(target.style.display).not.toBe("none");

		link.focus();
		target.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		await nextTick();
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
		expect(document.activeElement).toBe(trigger);
	});
});
