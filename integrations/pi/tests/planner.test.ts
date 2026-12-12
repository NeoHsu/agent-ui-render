import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { planReport } from "../../shared/planner.ts";
import { plain } from "../../shared/snapshot.ts";
import { chartLines, showRecords, summaryText } from "../snapshot.ts";

const root = new URL("../../../", import.meta.url);
const source = readFileSync(new URL("examples/pi-quarter-sales.csv", root), "utf8")
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => {
    const [month, product, value] = line.split(",");
    return { month, product, value: Number(value) };
  });
function report(title: string, columns: string[][], rows: unknown[][], view: unknown[]) {
  return { version: 1, t: title, d: [["sales", columns, rows]], v: [view] };
}
const money = ["revenue", "cur", "USD"];

describe("three turns from the same source via Rust plan", () => {
  test("trend, contribution ranking and top-three details preserve scope and previous cards", async () => {
    const months = [...new Set(source.map((r) => r.month))];
    const products = [...new Set(source.map((r) => r.product))];
    const monthly = months.map((m) => [
      m,
      source.filter((r) => r.month === m).reduce((a, r) => a + r.value, 0),
    ]);
    const changes = products.map((p) => {
      const rows = source.filter((r) => r.product === p);
      return { product: p, jan: rows[0].value, mar: rows[2].value, change: rows[2].value - rows[0].value };
    });
    const trend = await planReport(report("Q1 revenue", [["month", "s"], money], monthly, ["t", 0, 0, [1]]));
    const saved = JSON.stringify(trend);
    expect(summaryText(trend)).toContain("2026-01: 100,000 → 2026-02: 120,000 → 2026-03: 140,000");
    expect(summaryText(trend)).toMatch(/[\u2801-\u28ff]/u);
    expect(summaryText(trend)).not.toContain(" | ");
    expect(showRecords(trend.cards[0], false)).toBe(false);
    expect(showRecords(trend.cards[0], true)).toBe(true);
    const ranked = await planReport(
      report(
        "Jan → Mar contribution",
        [
          ["product", "s"],
          ["change", "cur", "USD"],
        ],
        changes.map((r) => [r.product, r.change]),
        ["b", 0, 0, [1]],
      ),
    );
    expect(ranked.cards[0].rows).toEqual([
      ["雲端", "35,000"],
      ["服務", "7,000"],
      ["配件", "3,000"],
      ["桌面", "-5,000"],
    ]);
    const bars = chartLines(ranked.cards[0], 60, false);
    expect(bars).toHaveLength(4);
    expect(bars[0]).toMatch(/│█+ +雲端 +\+35,000/);
    expect(bars[3]).toMatch(/█+│ +桌面 +-5,000/);
    expect(new Set(bars.map((s) => s.indexOf("│"))).size).toBe(1);
    expect(showRecords(ranked.cards[0], true)).toBe(false);
    const top = changes.sort((a, b) => b.change - a.change).slice(0, 3);
    const details = await planReport(
      report(
        "Top three · Jan → Mar",
        [
          ["product", "s"],
          ["jan", "cur", "USD"],
          ["mar", "cur", "USD"],
        ],
        top.map((r) => [r.product, r.jan, r.mar]),
        ["r", 0, [0, 1, 2]],
      ),
    );
    expect(details.cards[0].rows?.[2]).toEqual(["配件", "5,000", "8,000"]);
    expect(summaryText(details)).toContain("Mar (USD)");
    expect(showRecords(details.cards[0], false)).toBe(true);
    expect(chartLines(details.cards[0], 60, false)).toEqual([]);
    expect(JSON.parse(saved)).toEqual(trend);
  });
});

test("table projection and empty results are explicit", async () => {
  const p = report(
    "Projection",
    [["id", "s"], ["hidden", "s"], money],
    [["a", "secret-cell", 23]],
    ["r", 0, [2, 0]],
  );
  const s = await planReport(p);
  expect(s.cards[0].rows).toEqual([["23", "a"]]);
  expect(JSON.stringify(s)).not.toContain("secret-cell");
  const empty = await planReport(report("Empty", [["item", "s"], money], [], ["r", 0]));
  expect(summaryText(empty)).toContain("No rows.");
});

test("ranking uses all rows before clipping; summaries and snapshots stay bounded", async () => {
  const rows = Array.from({ length: 60 }, (_, i) => [`Item ${i}`, i]);
  const s = await planReport(report("Rank", [["item", "s"], money], rows, ["b", 0, 0, [1]]));
  expect(s.cards[0].rows?.length).toBe(10);
  expect(s.cards[0].rows?.[0][1]).toBe("59");
  expect(summaryText(s)).toContain("5 of 60 rows");
  expect(chartLines(s.cards[0], 60, true).at(-1)).toBe("10 of 60 rows");
  expect(summaryText(s).length).toBeLessThanOrEqual(2000);
});

test("multi-series and repeated categories are not misrepresented as a single ranking", async () => {
  const rows = [
    ["A", 0, 2],
    ["A", 3, 5],
  ];
  for (const view of [
    ["t", 0, 0, [1, 2]],
    ["b", 0, 0, [1]],
  ]) {
    const s = await planReport(report("Rows", [["item", "s"], money, ["cost", "n"]], rows, view));
    expect(s.cards[0].text).toContain("Source rows");
    expect(s.cards[0].rows?.length).toBe(2);
  }
});

test("two record projections on one dataset do not overwrite each other", async () => {
  const s = await planReport({
    version: 1,
    d: [["sales", [["product", "s"], money], [["雲端", 35000]]]],
    v: [
      ["r", 0, [0]],
      ["r", 0, [1]],
    ],
  });
  expect(s.cards.map((c) => c.rows)).toEqual([[["雲端"]], [["35,000"]]]);
});

test("missing requested dimension or amount is not charted as a real observation", async () => {
  const cols = [["month", "s"], money];
  for (const rows of [[[null, 5]], [["Mar", null]]]) {
    const s = await planReport(report("Missing", cols, rows, ["t", 0, 0, [1]]));
    expect(s.cards[0].chart).toBeUndefined();
    expect(summaryText(s)).toContain("—");
  }
  // Region is not a source column; the planner must not guess one.
  await expect(planReport(report("Region", cols, [["Mar", 5]], ["b", 0, 2, [1]]))).rejects.toThrow();
});

test("literal metrics keep currency, percentages, zero and clipped titles", async () => {
  const s = await planReport({
    version: 1,
    t: "x".repeat(150),
    m: [
      ["Balance", 0, "cur", "USD"],
      ["Share", 0.125, "pct", null, [-0.05, "pct"]],
    ],
  });
  expect(s.title.endsWith("…")).toBe(true);
  expect(summaryText(s)).toContain("0 USD");
  expect(summaryText(s)).toContain("12.5%  ·  ↓ -5.0%");
});

test("terminal controls, bidi and line breaks cannot become terminal markup", () => {
  expect(plain("a\u001b\u009b\r\n\u202e\u2028b")).toBe("a      b");
});

test("advanced charts fall back to source rows; panel scope and omitted blocks survive", async () => {
  for (const [file, version] of [
    ["v2-chart-showcase", 2],
    ["v3-tabbed-fleet", 3],
  ] as const) {
    const payload = JSON.parse(readFileSync(new URL(`examples/${file}.input.json`, root), "utf8"));
    if (version === 3) {
      delete payload.a;
      delete payload.m;
      delete payload.md;
      delete payload.i;
      delete payload.v;
    }
    const s = await planReport(payload);
    expect(s.omittedBlocks).toBeGreaterThan(0);
    if (version === 2) expect(s.cards[0].text).toContain("chart not drawn inline");
    else expect(s.cards.some((c) => c.title.includes(" · "))).toBe(true);
    expect(JSON.stringify(s)).not.toContain("vega-lite");
  }
});

test("invalid input, an oversized input and an aborted call do not poison the next request", async () => {
  await expect(planReport({ version: 1, v: [["r", 99]] })).rejects.toThrow(/Report planning failed/);
  await expect(planReport({ version: 1, schema: "ui.spec" })).rejects.toThrow(/compact/);
  await expect(planReport({ version: 1, t: "x".repeat(270000) })).rejects.toThrow(/256 KiB/);
  await expect(planReport({ version: 1 }, AbortSignal.abort())).rejects.toThrow();
  expect((await planReport({ version: 1, m: [["Total", 5]] })).cards[0].text).toBe("5");
});
