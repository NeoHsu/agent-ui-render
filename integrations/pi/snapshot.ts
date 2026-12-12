import { type Card, type Snapshot, rowNote, summaryText as summarize } from "../shared/snapshot.ts";
import { COMPACT_BARS, lineLines, rankingLines } from "./charts.ts";

export function chartLines(c: Card, width: number, expanded: boolean): string[] {
  if (c.chart?.kind === "line") return lineLines(c.chart, c.totalRows ?? 0, width);
  if (c.chart?.kind !== "ranking") return [];
  const rows = c.rows?.slice(0, expanded ? undefined : COMPACT_BARS) ?? [];
  const lines = rankingLines(c.chart, rows, width);
  const note = rowNote(c, rows.length);
  if (note) lines.push(note);
  return lines;
}

export function showRecords(c: Card, expanded: boolean): boolean {
  return !c.chart || (expanded && c.chart.kind === "line");
}

export function summaryText(s: Snapshot): string {
  return summarize(s, (card) => chartLines(card, 46, false));
}
