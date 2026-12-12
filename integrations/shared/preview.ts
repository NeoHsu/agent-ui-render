import { type Line, linePoints, sampleIndices } from "./series.ts";
import type { Answer, FormSpec } from "./form.ts";

type Preview = NonNullable<FormSpec["preview"]>;
type Series = { dates: string[]; values: number[] };
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

// Always recompute from the current controls and the original bounded source,
// never from rounded labels, sampled points or an earlier filter result.
function filter(spec: Extract<Preview, { kind: "filter" }>, answers: Answer[]): Series {
  const choice = spec.category === undefined ? undefined : answers[spec.category];
  const categories = typeof choice === "string" ? [choice] : choice;
  const range = spec.range === undefined ? undefined : answers[spec.range];
  const sums = new Map<string, number>();
  for (const [date, category, amount] of spec.rows) {
    if (Array.isArray(categories) && categories.length && !categories.includes(category)) continue;
    if (Array.isArray(range) && (date < range[0] || date > range[1])) continue;
    sums.set(date, (sums.get(date) ?? 0) + amount);
  }
  const dates = [...sums.keys()].sort();
  return { dates, values: dates.map((d) => sums.get(d) ?? 0) };
}

function growth(
  spec: Extract<Preview, { kind: "growth" }>,
  answers: Answer[],
  zh: boolean,
): Series | undefined {
  const base = Number(answers[spec.base]);
  const rate = Number(answers[spec.rate]);
  const months = Number(answers[spec.months]);
  if (!(base >= 0 && rate >= -100 && rate <= 100 && Number.isInteger(months) && months >= 1 && months <= 60))
    return;
  const values = Array.from({ length: months + 1 }, (_, i) => base * (1 + rate / 100) ** i);
  const dates = values.map((_, i) => {
    if (i === 0) return zh ? "現在" : "Now";
    return zh ? `第 ${i} 個月` : `Month ${i}`;
  });
  return { dates, values };
}

export type PreviewResult = { summary: string; heading: string; line?: Line; total: number };

export function calculate(spec: Preview, answers: Answer[], zh: boolean): PreviewResult | undefined {
  const forecast = spec.kind === "growth";
  const series = forecast ? growth(spec, answers, zh) : filter(spec, answers);
  if (!series) return;
  const { dates, values } = series;
  const currency = (n: number) => `${format.format(n)} ${spec.unit}`;
  if (!values.length) {
    const summary = zh ? "沒有符合條件的資料" : "No matching records";
    return { summary, heading: summary, total: 0 };
  }
  const total = values.slice(forecast ? 1 : 0).reduce((a, b) => a + b, 0);
  let heading = `${zh ? "期間合計" : "Total"} ${currency(total)}`;
  if (forecast) heading = `${zh ? "期間累計" : "Future total"} ${currency(total)}`;
  const summary = forecast
    ? `${dates.at(-1)} · ${currency(values[values.length - 1])} · ${heading}`
    : heading;
  const low = Math.min(...values);
  const high = Math.max(...values);
  const indices = sampleIndices(values);
  const line: Line = {
    kind: "line",
    points: linePoints(values, low, high, indices),
    labels: indices.map((i) => [dates[i], currency(values[i])]),
    low: currency(low),
    high: currency(high),
    caption: `${dates[0]} · ${currency(values[0])}`,
  };
  return { summary, heading, line, total: values.length };
}

export function growthIssue(zh: boolean) {
  return zh ? "請設定非負金額、−100 至 100% 的月成長率，以及 1 至 60 個月的整數。" : "Enter a nonnegative amount, −100 to 100% growth and 1–60 whole months.";
}
