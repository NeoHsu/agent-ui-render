// Only consume plans produced by the Rust CLI. Persist a bounded preview, never
// the entire plan, chart spec, or dataset in tool result details.
import { type Line, type Ranking, linePoints, sampleIndices } from "./series.ts";

type Cell = string | number | boolean | null;
type Column = { key: string; label: string; type: string; unit?: string };
type Dataset = { columns: Column[]; rows: Cell[][] };
type Block = {
  type: string;
  title?: string;
  label?: string;
  content?: string;
  level?: string;
  value?: Cell;
  format?: string;
  unit?: string;
  delta?: { direction?: string; label?: string };
  data?: string;
  columns?: string[];
  chart?: string;
  x?: string;
  y?: string[];
  spec?: unknown;
};
export type Plan = {
  schema: string;
  version: number;
  title?: string;
  summary?: string;
  blocks: Block[];
  datasets?: Record<string, Dataset>;
  panels?: { label: string; blocks: Block[] }[];
};
export type Card = {
  title: string;
  metric?: boolean;
  text?: string;
  columns?: string[];
  rows?: string[][];
  totalRows?: number;
  omittedColumns?: number;
  chart?: Line | Ranking; // absent on records, explicit fallbacks and legacy snapshots
};
export type Snapshot = {
  version: 1;
  title: string;
  summary: string;
  cards: Card[];
  omittedBlocks: number;
};
const MAX_BLOCKS = 5,
  MAX_ROWS = 10,
  MAX_COLS = 4;

// Treat every user-authored string as literal terminal data, including labels,
// diagnostics and stored cells. Never pass control characters through to Pi.
export function plain(value: unknown, max = 100): string {
  const text = String(value ?? "").replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, " ");
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}
const number = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 17 });
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumSignificantDigits: 15 });
function format(value: Cell | undefined, type?: string): string {
  if (value == null) return "—";
  if (typeof value !== "number") return plain(value);
  return plain((type === "percent" ? percent : number).format(value));
}
function label(name: string, unit?: string): string {
  return unit ? `${plain(name)} (${plain(unit, 24)})` : plain(name);
}
function table(ds: Dataset, indexes: number[], rows: Cell[][]): Partial<Card> {
  const shown = indexes.slice(0, MAX_COLS);
  return {
    columns: shown.map((i) => label(ds.columns[i].label, ds.columns[i].unit)),
    rows: rows.slice(0, MAX_ROWS).map((row) => shown.map((i) => format(row[i], ds.columns[i].type))),
    totalRows: rows.length,
    omittedColumns: indexes.length - shown.length,
  };
}
function makeLine(values: number[], ds: Dataset, x: number, y: number): Line {
  const low = values.reduce((a, b) => Math.min(a, b));
  const high = values.reduce((a, b) => Math.max(a, b));
  const type = ds.columns[y].type;
  const indices = sampleIndices(values);
  const labels = indices.map((i): [string, string] => [
    format(ds.rows[i][x], ds.columns[x].type),
    format(values[i], type),
  ]);
  const caption = (labels.length <= 3 ? labels : [labels[0], labels[labels.length - 1]])
    .map(([name, amount]) => `${name}: ${amount}`)
    .join(" → ");
  return {
    kind: "line",
    points: linePoints(values, low, high, indices),
    labels,
    low: format(low, type),
    high: format(high, type),
    caption,
  };
}
function cardFor(b: Block, plan: Plan): Card {
  const title = plain(b.title || b.label || b.chart || b.type);
  if (b.type === "metric") {
    const value = [format(b.value, b.format), plain(b.unit, 24)].filter(Boolean).join(" ");
    const arrow = new Map([
      ["up", "↑"],
      ["down", "↓"],
      ["flat", "→"],
    ]).get(b.delta?.direction ?? "");
    const delta = [arrow, plain(b.delta?.label)].filter(Boolean).join(" ");
    return { title, metric: true, text: [value, delta].filter(Boolean).join("  ·  ") };
  }
  if (b.type !== "chart" && b.type !== "table") {
    return {
      title: b.type === "alert" ? `${plain(b.level)} · ${title}` : title,
      text: plain(b.content, 240),
    };
  }
  const ds =
    b.data && plan.datasets && Object.hasOwn(plan.datasets, b.data) ? plan.datasets[b.data] : undefined;
  if (!ds) return { title, text: "No source dataset available." };
  const idx = (key: string) => ds.columns.findIndex((c) => c.key === key);
  let keys = b.columns;
  if (b.type !== "table") keys = b.x && b.y ? [b.x, ...b.y] : undefined;
  const indexes = keys?.length ? keys.map(idx).filter((i) => i >= 0) : ds.columns.map((_, i) => i);
  if (b.type === "table") return { title, ...table(ds, indexes, ds.rows) };
  return (
    singleSeries(b, ds, indexes) ?? {
      title,
      text: `Source rows (${plain(b.data)}); ${plain(b.chart)} chart not drawn inline.`,
      ...table(ds, indexes, ds.rows),
    }
  );
}

function singleSeries(b: Block, ds: Dataset, indexes: number[]): Card | undefined {
  if (b.spec || b.y?.length !== 1 || indexes.length !== 2 || !ds.rows.length) return;
  const [x, y] = indexes;
  if (ds.rows.some((r) => r[x] == null || r[x] === "")) return;
  const values = ds.rows.map((r) => r[y]);
  if (!values.every((v): v is number => typeof v === "number" && Number.isFinite(v))) return;
  const measure = label(ds.columns[y].label, ds.columns[y].unit);
  const heading = b.title ? { title: plain(b.title), text: measure } : { title: measure };
  if (b.chart === "line") {
    return {
      ...heading,
      chart: makeLine(values, ds, x, y),
      ...table(ds, indexes, ds.rows),
    };
  }
  if (b.chart !== "bar" || new Set(ds.rows.map((r) => r[x])).size !== ds.rows.length) return;
  // Sort before clipping; aggregation is the agent's job, never the display's.
  const sorted = [...ds.rows].sort((a, b) => (b[y] as number) - (a[y] as number));
  return {
    ...heading,
    chart: {
      kind: "ranking",
      values: sorted.slice(0, MAX_ROWS).map((r) => r[y] as number),
      min: Math.min(0, sorted[sorted.length - 1][y] as number),
      max: Math.max(0, sorted[0][y] as number),
    },
    ...table(ds, indexes, sorted),
  };
}
export function snapshot(plan: Plan): Snapshot {
  if (plan.schema !== "ui.spec" || !Array.isArray(plan.blocks))
    throw new Error("Unexpected planner output (expected ui.spec).");
  const cards: Card[] = [];
  let total = 0;
  function collect(blocks: Block[], panel?: string) {
    total += blocks.length;
    for (const block of blocks.slice(0, MAX_BLOCKS - cards.length)) {
      const card = cardFor(block, plan);
      if (panel) card.title = `${plain(panel)} · ${card.title}`;
      cards.push(card);
    }
  }
  collect(plan.blocks);
  for (const panel of plan.panels ?? []) collect(panel.blocks, panel.label);
  return {
    version: 1,
    title: plain(plan.title || "Report"),
    summary: plain(plan.summary, 240),
    cards,
    omittedBlocks: total - cards.length,
  };
}

export function rowNote(card: Card, displayed: number): string {
  if (!card.rows) return "";
  if (!card.totalRows) return "No rows.";
  const notes: string[] = [];
  if (displayed < card.totalRows) notes.push(`${displayed} of ${card.totalRows} rows`);
  if (card.omittedColumns) notes.push(`${card.omittedColumns} more columns`);
  return notes.join(" · ");
}

// Facts for non-UI hosts. Only Pi substitutes a terminal graph for chart rows.
export function summaryText(s: Snapshot, drawChart?: (card: Card) => string[]): string {
  const lines = [s.title, s.summary];
  for (const card of s.cards) {
    lines.push(card.title, card.text ?? "");
    if (card.chart && drawChart) {
      lines.push(...drawChart(card));
      continue;
    }
    if (card.chart?.kind === "line") {
      lines.push(card.chart.caption);
      continue;
    }
    if (card.columns) lines.push(card.columns.join(" | "));
    const rows = card.rows?.slice(0, card.chart ? 5 : 3) ?? [];
    lines.push(...rows.map((row) => row.join(" | ")), rowNote(card, rows.length));
  }
  if (s.omittedBlocks) lines.push(`${s.omittedBlocks} additional blocks not previewed.`);
  const text = lines.filter(Boolean).join("\n");
  return text.length > 2000 ? `${text.slice(0, 1980)}… (preview clipped)` : text;
}
