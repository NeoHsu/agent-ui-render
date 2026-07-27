import type { TooltipHandler } from "vega";
import type { ShallowRef } from "vue";

export type VegaTooltipEntry = {
	label: string;
	value: string;
};

export type VegaTooltipState = {
	visible: boolean;
	x: number;
	y: number;
	anchorX: number;
	anchorY: number;
	title: string | null;
	color: string | null;
	entries: readonly VegaTooltipEntry[];
};

export function emptyTooltipState(): VegaTooltipState {
	return {
		visible: false,
		x: 0,
		y: 0,
		anchorX: 0,
		anchorY: 0,
		title: null,
		color: null,
		entries: [],
	};
}

function displayValue(value: unknown): string {
	if (value === null || value === undefined) return "—";
	if (value instanceof Date) return value.toLocaleString();
	if (Array.isArray(value)) return value.map(displayValue).join(", ");
	if (typeof value === "object") return JSON.stringify(value);
	return String(value);
}

function tooltipLabel(label: string): string {
	const normalized = label.replace(/^__/, "").replaceAll("_", " ").trim();
	if (!normalized) return "Value";
	return normalized
		.split(/\s+/)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(" ");
}

function tooltipEntryValue(label: string, value: unknown): string {
	if (/^(series|dimension)$/i.test(label) && typeof value === "string") {
		return tooltipLabel(value);
	}
	return displayValue(value);
}

function tooltipEntries(value: unknown): VegaTooltipEntry[] {
	if (value && typeof value === "object" && !Array.isArray(value)) {
		return Object.entries(value).map(([label, item]) => {
			const displayLabel = tooltipLabel(label);
			return {
				label: displayLabel,
				value: tooltipEntryValue(displayLabel, item),
			};
		});
	}
	return [{ label: "Value", value: displayValue(value) }];
}

export function ariaTooltipEntries(label: string): VegaTooltipEntry[] {
	return label.split(";").map((part) => {
		const separator = part.indexOf(":");
		if (separator < 0) return { label: "Data", value: part.trim() };
		const displayLabel = tooltipLabel(part.slice(0, separator).trim());
		return {
			label: displayLabel,
			value: tooltipEntryValue(displayLabel, part.slice(separator + 1).trim()),
		};
	});
}

export function tooltipContent(entries: VegaTooltipEntry[]): {
	title: string | null;
	entries: VegaTooltipEntry[];
} {
	if (entries.length === 1 && entries[0]?.label === "Legend Item") {
		return { title: entries[0].value, entries: [] };
	}
	const titleEntry = entries.find(
		(entry) => !/^(value|amount|count|measure|size)$/i.test(entry.label),
	);
	if (!titleEntry || entries.length === 1) return { title: null, entries };
	return {
		title: titleEntry.value,
		entries: entries.filter((entry) => entry !== titleEntry),
	};
}

export function safeSceneColor(item: unknown): string | null {
	if (!item || typeof item !== "object") return null;
	const sceneItem = item as { fill?: unknown; stroke?: unknown };
	for (const candidate of [sceneItem.fill, sceneItem.stroke]) {
		if (
			typeof candidate === "string" &&
			(/^#[0-9a-f]{3,8}$/i.test(candidate) ||
				/^rgba?\([\d\s,.%]+\)$/i.test(candidate))
		) {
			return candidate;
		}
	}
	return null;
}

export function createTooltipHandler(
	host: Readonly<ShallowRef<HTMLElement | null>>,
	tooltip: ShallowRef<VegaTooltipState>,
): TooltipHandler {
	return (_handler, event, item, value) => {
		const element = host.value;
		if (!element || value === null || value === undefined) {
			tooltip.value = { ...tooltip.value, visible: false };
			return;
		}
		const bounds = element.getBoundingClientRect();
		const anchorX = Math.max(
			0,
			Math.min(event.clientX - bounds.left, bounds.width),
		);
		const anchorY = Math.max(
			0,
			Math.min(event.clientY - bounds.top, bounds.height),
		);
		const content = tooltipContent(tooltipEntries(value));
		tooltip.value = {
			visible: true,
			x:
				element.offsetLeft +
				Math.min(Math.max(12, anchorX + 14), Math.max(12, bounds.width - 260)),
			y: element.offsetTop + Math.max(12, anchorY + 14),
			anchorX: element.offsetLeft + anchorX,
			anchorY: element.offsetTop + anchorY,
			title: content.title,
			color: safeSceneColor(item),
			entries: content.entries,
		};
	};
}
