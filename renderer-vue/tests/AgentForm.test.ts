import { expect, test, vi } from "vitest";
import { createApp, h, nextTick, shallowRef } from "vue";
import type { ValidatedForm } from "../../integrations/shared/form.ts";
import AgentForm from "../interactive/AgentForm.vue";

// Hand-built post-validation fixture; Rust and MCP tests cover untrusted input.
const forecast = {
	title: "Monthly forecast",
	fields: [
		{ type: "number", label: "Base", initial: 140000 },
		{ type: "slider", label: "Rate", min: 0, max: 30, initial: 10 },
		{ type: "number", label: "Months", initial: 6 },
	],
	preview: { kind: "growth", base: 0, rate: 1, months: 2, unit: "USD" },
} as ValidatedForm;

function mount(send?: (message: string) => Promise<boolean>) {
	const form = shallowRef(forecast);
	const deliver = shallowRef(send);
	const target = document.createElement("div");
	document.body.append(target);
	const app = createApp({ render: () => h(AgentForm, { form: form.value, send: deliver.value }) });
	app.mount(target);
	const root = target.firstElementChild?.shadowRoot;
	if (!root) throw new Error("Missing form shadow root");
	const button = (label: string) => {
		const node = [...root.querySelectorAll("button")].find((item) => item.textContent === label);
		if (!node) throw new Error(`Missing button ${label}`);
		return node;
	};
	return { form, deliver, root, button, close() { app.unmount(); target.remove(); } };
}

test("Vue projects a local preview, then sends exactly the reviewed text once", async () => {
	const send = vi.fn(async (_message: string) => true);
	const card = mount(send);
	try {
		const input = card.root.querySelector<HTMLInputElement>('input[type="range"]');
		if (!input) throw new Error("Missing slider");
		expect(card.root.querySelector("output")?.textContent).toContain("248,018.54 USD");
		input.value = "11";
		input.dispatchEvent(new Event("input", { bubbles: true }));
		expect(card.root.querySelector("output")?.textContent).toContain("261,858.04 USD");
		expect(forecast.fields[1].initial).toBe(10);
		card.button("Review answers").click();
		const text = card.root.querySelector("textarea")?.value;
		expect(text).toContain("Rate: 11");
		expect(send).not.toHaveBeenCalled();
		card.button("Send to chat").click();
		card.button("Send to chat").click();
		await nextTick();
		expect(send).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith(text);
	} finally { card.close(); }
});

test("changing the chat never forwards a stale review to its new recipient", async () => {
	const oldChat = vi.fn(async () => true);
	const newChat = vi.fn(async () => true);
	const card = mount(oldChat);
	try {
		card.button("Review answers").click();
		const stale = card.button("Send to chat");
		card.deliver.value = newChat;
		await nextTick();
		stale.click();
		expect(oldChat).not.toHaveBeenCalled();
		expect(newChat).not.toHaveBeenCalled();
		expect(card.root.querySelector("textarea")).toBeNull();
	} finally { card.close(); }
});

test("Vue discards stale reviews, scopes styles and supports a manual text fallback", async () => {
	const send = vi.fn(async () => true);
	const card = mount(send);
	const manual = mount();
	try {
		card.button("Review answers").click();
		const stale = card.button("Send to chat");
		card.form.value = { ...forecast, title: "Replacement" };
		await nextTick();
		stale.click();
		expect(send).not.toHaveBeenCalled();
		expect(card.root.querySelector("h1")?.textContent).toBe("Replacement");
		expect(card.root.querySelector("textarea")).toBeNull();
		expect(manual.root.querySelector("style")?.textContent).toContain(".interactive");
		manual.button("Review answers").click();
		expect(manual.root.querySelector("[role=status]")?.textContent).toContain("Direct submission unavailable");
		expect(manual.root.querySelector("h1")?.textContent).toBe("Monthly forecast");
	} finally { card.close(); manual.close(); }
});
