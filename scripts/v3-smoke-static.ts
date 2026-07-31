import { assert } from "./cdp-smoke.ts";
import {
	type BunRuntime,
	panelHeadings,
	panelIds,
	readFileUrl,
} from "./v3-smoke-driver.ts";

export async function validateStaticV3Html(
	bun: BunRuntime,
	staticHtmlUrl: string,
): Promise<void> {
	const staticHtml = await readFileUrl(bun, staticHtmlUrl, "static v3 HTML");
	assert(
		staticHtml.includes('class="card report-toc"'),
		"static v3 TOC missing",
	);
	for (let index = 0; index < panelIds.length; index += 1) {
		assert(
			staticHtml.includes(
				`<h2 id="panel-${panelIds[index]}-heading">${panelHeadings[index]}</h2>`,
			),
			`static v3 panel heading missing: ${panelHeadings[index]}`,
		);
	}
	assert(
		(staticHtml.match(/<footer class="footer">/g) ?? []).length === 1,
		"static v3 report must contain exactly one footer",
	);
	assert(
		(staticHtml.match(/<details class="methodology-content" open>/g) ?? [])
			.length >= 11,
		"static v3 report should expand panel and view methodology",
	);
	assert(
		!staticHtml.includes("<script"),
		"static v3 report must not contain JavaScript",
	);
}
