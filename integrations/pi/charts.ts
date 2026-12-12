// Terminal geometry only. No Pi runtime dependency: print/RPC and the TUI use
// the same picture. Session data is bounded independently of terminal width.
import type { Line, Ranking } from "../shared/series.ts";
export const COMPACT_BARS = 5;

// A Braille cell is a 2×4 dot grid. Join the observed vertices with straight
// segments, not a fitted curve. The end labels carry the exact values in text.
export function lineLines(line: Omit<Line, "labels">, total: number, width: number): string[] {
  if (line.points.length < 2 || width < 8) return [line.caption];
  const tickWidth = Math.max(line.low.length, line.high.length); // formatted numbers only
  const ticks = width >= tickWidth + 10;
  const w = Math.min(width - (ticks ? tickWidth + 2 : 0), 36);
  const h = line.points.every(([, level]) => level === line.points[0][1]) ? 1 : 4;
  const grid = Array.from({ length: h }, () => Array<number>(w).fill(0));
  const bits = [
    [1, 2, 4, 64],
    [8, 16, 32, 128],
  ];
  let lastX = 0,
    lastY = 0;
  for (const [i, [t, level]] of line.points.entries()) {
    const x = Math.round(t * (2 * w - 1)),
      y = Math.round((1 - level) * (4 * h - 1));
    const steps = i ? Math.max(1, Math.abs(x - lastX), Math.abs(y - lastY)) : 0;
    for (let j = 0; j <= steps; j++) {
      const px = steps ? Math.round(lastX + ((x - lastX) * j) / steps) : x;
      const py = steps ? Math.round(lastY + ((y - lastY) * j) / steps) : y;
      grid[py >> 2][px >> 1] |= bits[px % 2][py % 4];
    }
    // Mark real observations on sparse series, not every interpolated cell.
    if (total <= 8) grid[y >> 2][x >> 1] = -1;
    lastX = x;
    lastY = y;
  }
  const lines = grid.map((row, i) => {
    let tick = "";
    if (i === 0) tick = line.high;
    else if (i === h - 1) tick = line.low;
    return (
      (ticks ? `${tick.padStart(tickWidth)} │` : "") +
      row
        .map((c) => {
          if (c === -1) return "●";
          return c ? String.fromCodePoint(0x2800 + c) : " ";
        })
        .join("")
        .trimEnd()
    );
  });
  lines.push(line.caption);
  if (total > line.points.length) lines.push(`${line.points.length} of ${total} points plotted`);
  return lines;
}

// Allocate both sides of a shared zero baseline from the *full* series. The
// same value has the same length when expanded, including negative-only data.
export function rankingLines(chart: Ranking, rows: string[][], width: number): string[] {
  const cells = Math.max(2, Math.min(24, Math.floor(width * 0.48)));
  const scale = Math.max(-chart.min, chart.max) || 1;
  const neg = -chart.min / scale,
    pos = chart.max / scale;
  const left = Math.max(
    Number(chart.min < 0),
    Math.min(cells - Number(chart.max > 0), Math.round((cells * neg) / (neg + pos || 1))),
  );
  const right = cells - left;
  return rows.flatMap(([name, amount], i) => {
    const v = chart.values[i];
    const n = v < 0 ? Math.max(1, Math.round((v / chart.min) * left)) : 0;
    const p = v > 0 ? Math.max(1, Math.round((v / chart.max) * right)) : 0;
    const bar = `${" ".repeat(left - n)}${"█".repeat(n)}│${"█".repeat(p)}`;
    const fact = `${name}  ${v > 0 ? "+" : ""}${amount}`;
    return width < 32 ? [fact, bar] : [`${bar.padEnd(cells + 1)}  ${fact}`];
  });
}
