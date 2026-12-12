import { expect, test } from "bun:test";
import { stripVTControlCharacters } from "node:util";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import register from "../index.ts";

// Use the actual registered renderer (including pi-tui's Text/Markdown).
// Only the outer host registration and colour callbacks are substituted.
initTheme("dark");
let tool;
register({
  registerTool(definition) {
    if (definition.name === "show_report") tool = definition;
  },
});
const theme = { bold: (s) => s, fg: (_, s) => s };
const data = [
  "sales",
  [
    ["item", "s"],
    ["value", "cur", "USD"],
  ],
  [
    ["雲端", 35000],
    ["桌面", -5000],
  ],
];
async function result(view) {
  return tool.execute("offline", { report: { version: 1, t: "銷售", d: [data], v: [view] } });
}
function frame(component, width) {
  const lines = component.render(width);
  expect(lines.every((s) => visibleWidth(s) <= width)).toBe(true);
  return lines.map(stripVTControlCharacters).join("\n");
}

test("transcript: collapsed trend / ranking / records are visibly distinct; expand, resize and replay", async () => {
  const reports = await Promise.all(
    [
      ["t", 0, 0, [1]],
      ["b", 0, 0, [1]],
      ["r", 0],
    ].map(result),
  );
  // JSON round trip: render strictly from the persisted result, without execute().
  const cards = JSON.parse(JSON.stringify(reports));
  const render = (i, expanded) => tool.renderResult(cards[i], { expanded, isPartial: false }, theme);
  const line = render(0, false),
    bars = render(1, false),
    records = render(2, false);
  for (const width of [100, 32, 24, 60]) {
    const trend = frame(line, width),
      rank = frame(bars, width),
      details = frame(records, width);
    expect(trend).toMatch(/[\u2801-\u28ff]/u);
    expect(trend).not.toContain("┌");
    expect(rank).toContain("█│");
    expect(rank).toContain("│█");
    expect(rank).not.toContain("┌");
    expect(details).toContain("┌");
    expect(details).not.toContain("█");
    for (const display of [trend, rank, details]) {
      expect(display).toContain("USD");
      expect(display).toContain("35,000");
      expect(display).toContain("-5,000");
    }
  }
  expect(frame(render(0, true), 60)).toContain("┌");
  expect(frame(render(1, true), 60)).not.toContain("┌");
  line.invalidate();
  expect(frame(line, 60)).not.toContain("┌");
});

test("print/RPC retain the facts, and tool errors never draw a chart", async () => {
  const res = await result(["b", 0, 0, [1]]);
  expect(res.content[0].text).toContain("桌面  -5,000");
  expect(res.content[0].text).not.toContain(" | ");
  const err = tool.renderResult(
    { content: [{ type: "text", text: "No source" }] },
    { expanded: false },
    theme,
  );
  expect(frame(err, 32).trim()).toBe("No source");
});
