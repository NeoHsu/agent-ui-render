import { expect, test } from "bun:test";
import { linePoints } from "../../shared/series.ts";
import { lineLines, rankingLines } from "../charts.ts";
import { showRecords, summaryText } from "../snapshot.ts";

test("sampled line retains a one-row spike, trough and both endpoints at their sequence positions", () => {
  const values = Array<number>(82).fill(0);
  values[12] = 99;
  values[13] = -99;
  const points = linePoints(values, -99, 99);
  expect(points.length).toBeLessThanOrEqual(24);
  expect(points).toContainEqual([12 / 81, 1]);
  expect(points).toContainEqual([13 / 81, 0]);
  expect([points[0], points.at(-1)]).toEqual([
    [0, 0.5],
    [1, 0.5],
  ]);
  expect(
    lineLines({ kind: "line", points, low: "-99", high: "99", caption: "endpoints" }, 82, 32).at(-1),
  ).toContain("of 82 points plotted");
});

test("line keeps the numeric facts on narrow terminals, singleton and constant series", () => {
  const flat = {
    kind: "line",
    points: linePoints([5, 5], 5, 5),
    low: "5",
    high: "5",
    caption: "一月: 5 → 三月: 5",
  } as const;
  const lines = lineLines(flat, 2, 32);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/●.+●/);
  expect(lineLines(flat, 2, 6)).toEqual([flat.caption]);
  expect(lineLines({ ...flat, points: [[0, 0.5]], caption: "一月: 5" }, 1, 32)).toEqual(["一月: 5"]);
  expect(linePoints([-Number.MAX_VALUE, 0, Number.MAX_VALUE], -Number.MAX_VALUE, Number.MAX_VALUE)).toEqual([
    [0, 0],
    [0.5, 0.5],
    [1, 1],
  ]);
});

test("zero has no bar; all-negative values extend left, keep signed labels at narrow widths", () => {
  const chart = { kind: "ranking", values: [0, -1, -4], min: -4, max: 0 } as const;
  const rows = [
    ["零", "0"],
    ["小", "-1"],
    ["大", "-4"],
  ];
  const out = rankingLines({ ...chart, values: [...chart.values] }, rows, 24);
  expect(out).toHaveLength(6);
  expect(out[1].trim()).toBe("│");
  expect(out[2]).toBe("小  -1");
  expect(out[3]).toMatch(/█+│$/);
  expect(out[5].match(/█/g)?.length).toBeGreaterThan(out[3].match(/█/g)?.length ?? 0);
});

test("existing session snapshots with only formatted cells are readable, never inferred as charts", () => {
  const old = {
    title: "bar",
    text: "Ranking · change (USD) ↓",
    columns: ["product", "USD"],
    rows: [["舊", "-1,000"]],
    totalRows: 1,
  };
  expect(showRecords(old, false)).toBe(true);
  expect(summaryText({ version: 1, title: "Legacy", summary: "", cards: [old], omittedBlocks: 0 })).toContain(
    "舊 | -1,000",
  );
});
