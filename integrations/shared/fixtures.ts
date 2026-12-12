import { readFileSync } from "node:fs";

// Each projection is computed from the original CSV, not from a previous card.
const csv = readFileSync(new URL("../../examples/pi-quarter-sales.csv", import.meta.url), "utf8");
const sales = csv
  .trim()
  .split("\n")
  .slice(1)
  .map((line) => {
    const [month, product, amount] = line.split(",");
    return { month, product, amount: Number(amount) };
  });
const months = [...new Set(sales.map((s) => s.month))].sort();
const products = [...new Set(sales.map((s) => s.product))];
const sum = (month: string, product?: string) =>
  sales
    .filter((s) => s.month === month && (!product || s.product === product))
    .reduce((acc, sale) => acc + sale.amount, 0);
const growth = products.map((p) => ({ product: p, diff: sum(months[2], p) - sum(months[0], p) }));
export const forecast = {
  title: "月營收預測",
  fields: [
    { type: "number", label: "目前月營收 (USD)", min: 0, initial: 140000, required: true },
    { type: "slider", label: "每月成長率 (%)", min: -20, max: 30, initial: 10 },
    { type: "select", label: "預測月數", options: ["3", "6", "12"], initial: "6", required: true },
  ],
  preview: { kind: "growth", base: 0, rate: 1, months: 2, unit: "USD" },
};
export const filters = {
  title: "營收篩選",
  fields: [
    { type: "multi", label: "產品", options: products },
    { type: "dateRange", label: "期間" },
  ],
  preview: {
    kind: "filter",
    category: 0,
    range: 1,
    unit: "USD",
    rows: sales.map((row) => [`${row.month}-01`, row.product, row.amount]),
  },
};
export const trip = {
  title: "日本旅行需求",
  fields: [
    { type: "text", label: "城市", required: true },
    { type: "number", label: "預算 (TWD)", min: 0, step: 1000, required: true },
    { type: "dateRange", label: "旅行日期", required: true },
    { type: "radio", label: "步調", options: ["悠閒", "緊湊"], initial: "悠閒" },
    { type: "multi", label: "偏好", options: ["美食", "自然", "溫泉"], required: true },
    { type: "checkbox", label: "帶小孩" },
    { type: "switch", label: "安排自駕" },
    { type: "date", label: "最晚訂票日" },
    { type: "textarea", label: "其他需求" },
  ],
};
const product = ["product", "s", "", "產品"];
const money = (key: string, label: string) => [key, "cur", "USD", label];
export const trend = {
  version: 1,
  t: "2026 年第一季每月營收",
  d: [["sales", [["month", "s"], money("revenue", "營收")], months.map((m) => [m, sum(m)])]],
  v: [["t", 0, 0, [1]]],
};
export const ranking = {
  version: 1,
  t: "1 月至 3 月 · 產品成長貢獻",
  d: [["changes", [product, money("growth", "營收增減")], growth.map((p) => [p.product, p.diff])]],
  v: [["b", 0, 0, [1]]],
};
export const details = {
  version: 1,
  t: "成長前三名 · 1 月與 3 月營收",
  d: [
    [
      "top",
      [product, money("jan", "1 月"), money("mar", "3 月")],
      [...growth]
        .sort((a, b) => b.diff - a.diff)
        .slice(0, 3)
        .map(({ product: p }) => [p, sum(months[0], p), sum(months[2], p)]),
    ],
  ],
  v: [["r", 0]],
};
