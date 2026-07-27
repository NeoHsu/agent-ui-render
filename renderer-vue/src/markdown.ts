import { isSemanticTone, type SemanticTone } from "./format.js";

export type MarkdownInlineNode =
	| { type: "text"; text: string }
	| { type: "strong"; children: MarkdownInlineNode[] }
	| { type: "em"; children: MarkdownInlineNode[] }
	| { type: "code"; text: string }
	| { type: "semantic"; tone: SemanticTone; children: MarkdownInlineNode[] }
	| { type: "link"; href: string; children: MarkdownInlineNode[] };

export type MarkdownBlockNode =
	| { type: "heading"; level: 1 | 2 | 3; children: MarkdownInlineNode[] }
	| { type: "paragraph"; children: MarkdownInlineNode[] }
	| { type: "list"; ordered: boolean; items: MarkdownInlineNode[][] }
	| { type: "blockquote"; children: MarkdownInlineNode[] }
	| { type: "code"; language?: string; text: string }
	| { type: "hr" };

type LineCursor = {
	lines: string[];
	index: number;
};

type InlineMatch = {
	nodes: MarkdownInlineNode[];
	nextIndex: number;
};

export function parseSafeMarkdown(source: string): MarkdownBlockNode[] {
	const cursor: LineCursor = {
		lines: source.replace(/\r\n?/g, "\n").trimEnd().split("\n"),
		index: 0,
	};
	const blocks: MarkdownBlockNode[] = [];

	while (!cursorDone(cursor)) {
		skipBlankLines(cursor);
		if (cursorDone(cursor)) break;
		blocks.push(parseBlock(cursor));
	}

	return blocks;
}

function parseBlock(cursor: LineCursor): MarkdownBlockNode {
	return (
		parseFencedCode(cursor) ??
		parseHorizontalRule(cursor) ??
		parseHeading(cursor) ??
		parseBlockquote(cursor) ??
		parseList(cursor) ??
		parseParagraph(cursor)
	);
}

function parseFencedCode(cursor: LineCursor): MarkdownBlockNode | null {
	const fence = currentLine(cursor).match(/^```([A-Za-z0-9_-]+)?\s*$/);
	if (!fence) return null;

	const language = fence[1];
	cursor.index += 1;
	const codeLines = takeLinesUntil(cursor, (line) => /^```\s*$/.test(line));
	if (!cursorDone(cursor)) cursor.index += 1;
	const block: MarkdownBlockNode = {
		type: "code",
		text: codeLines.join("\n"),
	};
	if (language) block.language = language;
	return block;
}

function parseHorizontalRule(cursor: LineCursor): MarkdownBlockNode | null {
	if (!/^\s*(?:---|\*\*\*)\s*$/.test(currentLine(cursor))) return null;
	cursor.index += 1;
	return { type: "hr" };
}

function parseHeading(cursor: LineCursor): MarkdownBlockNode | null {
	const heading = currentLine(cursor).match(/^(#{1,3})\s+(.+)$/);
	if (!heading?.[1] || !heading[2]) return null;
	cursor.index += 1;
	return {
		type: "heading",
		level: heading[1].length as 1 | 2 | 3,
		children: parseInlineMarkdown(heading[2].trim()),
	};
}

function parseBlockquote(cursor: LineCursor): MarkdownBlockNode | null {
	if (!/^\s*>\s?/.test(currentLine(cursor))) return null;
	const quoteLines = takeLinesWhile(cursor, (line) => /^\s*>\s?/.test(line));
	return {
		type: "blockquote",
		children: parseInlineMarkdown(
			quoteLines
				.map((line) => line.replace(/^\s*>\s?/, ""))
				.join(" ")
				.trim(),
		),
	};
}

function parseList(cursor: LineCursor): MarkdownBlockNode | null {
	const firstLine = currentLine(cursor);
	if (!/^\s*(?:[-*]|\d+\.)\s+(.+)$/.test(firstLine)) return null;
	const ordered = /^\s*\d+\./.test(firstLine);
	const pattern = ordered ? /^\s*\d+\.\s+(.+)$/ : /^\s*[-*]\s+(.+)$/;
	const items = takeLinesWhile(cursor, (line) => pattern.test(line)).flatMap(
		(line) => {
			const content = line.match(pattern)?.[1];
			return content ? [parseInlineMarkdown(content.trim())] : [];
		},
	);
	return { type: "list", ordered, items };
}

function parseParagraph(cursor: LineCursor): MarkdownBlockNode {
	const paragraphLines: string[] = [];
	while (!cursorDone(cursor)) {
		const line = currentLine(cursor);
		if (!line.trim() || (paragraphLines.length > 0 && isBlockStart(line)))
			break;
		paragraphLines.push(line.trim());
		cursor.index += 1;
	}
	return {
		type: "paragraph",
		children: parseInlineMarkdown(paragraphLines.join(" ")),
	};
}

function currentLine(cursor: LineCursor): string {
	return cursor.lines[cursor.index] ?? "";
}

function cursorDone(cursor: LineCursor): boolean {
	return cursor.index >= cursor.lines.length;
}

function skipBlankLines(cursor: LineCursor): void {
	while (!cursorDone(cursor) && !currentLine(cursor).trim()) cursor.index += 1;
}

function takeLinesWhile(
	cursor: LineCursor,
	predicate: (line: string) => boolean,
): string[] {
	const lines: string[] = [];
	while (!cursorDone(cursor) && predicate(currentLine(cursor))) {
		lines.push(currentLine(cursor));
		cursor.index += 1;
	}
	return lines;
}

function takeLinesUntil(
	cursor: LineCursor,
	predicate: (line: string) => boolean,
): string[] {
	return takeLinesWhile(cursor, (line) => !predicate(line));
}

export function parseInlineMarkdown(
	value: string,
	depth = 0,
): MarkdownInlineNode[] {
	if (!value) return [];
	if (depth > 6) return [{ type: "text", text: value }];

	const nodes: MarkdownInlineNode[] = [];
	let buffer = "";
	let index = 0;

	const flush = (): void => {
		if (!buffer) return;
		nodes.push({ type: "text", text: buffer });
		buffer = "";
	};

	for (; index < value.length; ) {
		const match = matchInlineToken(value, index, depth);
		if (match) {
			flush();
			nodes.push(...match.nodes);
			index = match.nextIndex;
			continue;
		}
		buffer += value[index] ?? "";
		index += 1;
	}

	flush();
	return nodes;
}

function matchInlineToken(
	value: string,
	index: number,
	depth: number,
): InlineMatch | null {
	return (
		matchInlineCode(value, index) ??
		matchSemanticToken(value, index, depth) ??
		matchDelimited(value, index, depth, {
			delimiter: "**",
			type: "strong",
		}) ??
		matchDelimited(value, index, depth, { delimiter: "*", type: "em" }) ??
		matchLink(value, index, depth)
	);
}

function matchInlineCode(value: string, index: number): InlineMatch | null {
	if (value[index] !== "`") return null;
	const end = value.indexOf("`", index + 1);
	if (end <= index + 1) return null;
	return {
		nodes: [{ type: "code", text: value.slice(index + 1, end) }],
		nextIndex: end + 1,
	};
}

function matchSemanticToken(
	value: string,
	index: number,
	depth: number,
): InlineMatch | null {
	if (value[index] !== "{") return null;
	const prefix = value.slice(index).match(/^\{([a-z]+):\s*/i);
	const tone = prefix?.[1]?.toLowerCase();
	if (!prefix || !tone || !isSemanticTone(tone)) return null;
	const contentStart = index + prefix[0].length;
	const end = value.indexOf("}", contentStart);
	if (end <= contentStart) return null;
	return {
		nodes: [
			{
				type: "semantic",
				tone,
				children: parseInlineMarkdown(
					value.slice(contentStart, end),
					depth + 1,
				),
			},
		],
		nextIndex: end + 1,
	};
}

function matchDelimited(
	value: string,
	index: number,
	depth: number,
	options: { delimiter: "*" | "**"; type: "em" | "strong" },
): InlineMatch | null {
	const { delimiter, type } = options;
	if (!value.startsWith(delimiter, index)) return null;
	if (delimiter === "*" && value.startsWith("**", index)) return null;
	const contentStart = index + delimiter.length;
	const end = value.indexOf(delimiter, contentStart);
	if (end <= contentStart) return null;
	return {
		nodes: [
			{
				type,
				children: parseInlineMarkdown(
					value.slice(contentStart, end),
					depth + 1,
				),
			},
		],
		nextIndex: end + delimiter.length,
	};
}

function matchLink(
	value: string,
	index: number,
	depth: number,
): InlineMatch | null {
	if (value[index] !== "[") return null;
	const closeLabel = value.indexOf("](", index + 1);
	const closeHref = closeLabel >= 0 ? value.indexOf(")", closeLabel + 2) : -1;
	if (closeLabel <= index + 1 || closeHref <= closeLabel + 2) return null;

	const label = parseInlineMarkdown(
		value.slice(index + 1, closeLabel),
		depth + 1,
	);
	const href = sanitizeHref(value.slice(closeLabel + 2, closeHref));
	return {
		nodes: href ? [{ type: "link", href, children: label }] : label,
		nextIndex: closeHref + 1,
	};
}

export function markdownToHtml(source: string): string {
	return parseSafeMarkdown(source).map(renderBlockHtml).join("\n");
}

function renderBlockHtml(block: MarkdownBlockNode): string {
	switch (block.type) {
		case "heading": {
			const tag = `h${block.level + 2}`;
			return `<${tag}>${renderInlineHtml(block.children)}</${tag}>`;
		}
		case "paragraph":
			return `<p>${renderInlineHtml(block.children)}</p>`;
		case "list": {
			const tag = block.ordered ? "ol" : "ul";
			const items = block.items
				.map((item) => `<li>${renderInlineHtml(item)}</li>`)
				.join("");
			return `<${tag}>${items}</${tag}>`;
		}
		case "blockquote":
			return `<blockquote><p>${renderInlineHtml(block.children)}</p></blockquote>`;
		case "code": {
			const language = block.language
				? ` data-language="${escapeHtml(block.language)}"`
				: "";
			return `<pre${language}><code>${escapeHtml(block.text)}</code></pre>`;
		}
		case "hr":
			return "<hr>";
		default:
			return "";
	}
}

function renderInlineHtml(nodes: MarkdownInlineNode[]): string {
	return nodes.map(renderInlineNodeHtml).join("");
}

function renderInlineNodeHtml(node: MarkdownInlineNode): string {
	switch (node.type) {
		case "text":
			return escapeHtml(node.text);
		case "strong":
			return `<strong>${renderInlineHtml(node.children)}</strong>`;
		case "em":
			return `<em>${renderInlineHtml(node.children)}</em>`;
		case "code":
			return `<code>${escapeHtml(node.text)}</code>`;
		case "semantic":
			return `<span class="semantic semantic-${node.tone}">${renderInlineHtml(node.children)}</span>`;
		case "link": {
			const external = /^https?:\/\//i.test(node.href);
			const attrs = external
				? ' target="_blank" rel="noopener noreferrer"'
				: "";
			return `<a href="${escapeHtml(node.href)}"${attrs}>${renderInlineHtml(node.children)}</a>`;
		}
		default:
			return "";
	}
}

function isBlockStart(line: string): boolean {
	return (
		/^```/.test(line) ||
		/^(#{1,3})\s+/.test(line) ||
		/^\s*(?:---|\*\*\*)\s*$/.test(line) ||
		/^\s*>\s?/.test(line) ||
		/^\s*(?:[-*]|\d+\.)\s+/.test(line)
	);
}

function sanitizeHref(value: string): string {
	if (
		!value ||
		Array.from(value).some((character) => {
			const codePoint = character.codePointAt(0) ?? 0;
			return character.trim() === "" || codePoint < 0x20 || codePoint === 0x7f;
		})
	) {
		return "";
	}
	if (/^(?:https?:|mailto:)/i.test(value)) return value;
	if (value.startsWith("#")) return value;
	if (value.startsWith("/") && !value.startsWith("//")) return value;
	return "";
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
