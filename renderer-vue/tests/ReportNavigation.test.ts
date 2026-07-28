import { afterEach, describe, expect, it } from "vitest";
import { type App, createApp, defineComponent, h, nextTick, ref } from "vue";
import ReportNavigation from "../src/components/ReportNavigation.vue";
import type { ReportPanel } from "../src/types.js";

const activeApps: App[] = [];
const panels: ReportPanel[] = [
	{ id: "one", label: "One", insights: ["one"] },
	{ id: "two", label: "Two", insights: ["two"] },
	{ id: "three", label: "Three", insights: ["three"] },
];

function mountNavigation() {
	const activeId = ref("one");
	const host = document.createElement("div");
	document.body.append(host);
	const app = createApp(
		defineComponent({
			setup: () => () =>
				h(ReportNavigation, {
					panels,
					idPrefix: "test-report",
					modelValue: activeId.value,
					"onUpdate:modelValue": (id: string) => {
						activeId.value = id;
					},
				}),
		}),
	);
	activeApps.push(app);
	app.mount(host);
	return { activeId, host };
}

afterEach(() => {
	for (const app of activeApps.splice(0)) app.unmount();
	document.body.replaceChildren();
});

describe("ReportNavigation", () => {
	it("uses automatic activation and roving focus for tab keys", async () => {
		const { activeId, host } = mountNavigation();
		const tabs = host.querySelectorAll<HTMLButtonElement>("[role='tab']");

		tabs.item(0).focus();
		tabs.item(0).dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
		);
		await nextTick();
		expect(activeId.value).toBe("two");
		expect(document.activeElement).toBe(tabs.item(1));
		expect(tabs.item(1).getAttribute("aria-selected")).toBe("true");
		expect([...tabs].map((tab) => tab.tabIndex)).toEqual([-1, 0, -1]);

		tabs.item(1).dispatchEvent(
			new KeyboardEvent("keydown", { key: "End", bubbles: true }),
		);
		await nextTick();
		expect(activeId.value).toBe("three");
		expect(document.activeElement).toBe(tabs.item(2));

		tabs.item(2).dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
		);
		await nextTick();
		expect(activeId.value).toBe("one");
		expect(document.activeElement).toBe(tabs.item(0));

		tabs.item(0).dispatchEvent(
			new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
		);
		await nextTick();
		expect(activeId.value).toBe("three");
		expect(document.activeElement).toBe(tabs.item(2));

		tabs.item(2).dispatchEvent(
			new KeyboardEvent("keydown", { key: "Home", bubbles: true }),
		);
		await nextTick();
		expect(activeId.value).toBe("one");
	});

	it("renders linked ARIA tabs and a visibly labelled native select", async () => {
		const { activeId, host } = mountNavigation();
		const tabs = host.querySelectorAll<HTMLButtonElement>("[role='tab']");
		const select = host.querySelector<HTMLSelectElement>("select");
		const label = host.querySelector<HTMLLabelElement>("label");
		if (!select || !label) throw new Error("Missing mobile panel selector");

		expect(label.textContent).toContain("Report section");
		expect(label.htmlFor).toBe(select.id);
		expect(tabs.item(0).getAttribute("aria-controls")).toBe(
			"test-report-panel-one",
		);
		expect(tabs.item(0).id).toBe("test-report-tab-one");

		select.value = "three";
		select.dispatchEvent(new Event("change", { bubbles: true }));
		await nextTick();
		expect(activeId.value).toBe("three");
		expect(select.value).toBe("three");
	});
});
