export type Line = {
  kind: "line";
  points: [number, number][]; // fractional (sequence position, height)
  labels: [string, string][]; // original label and formatted measure for each sampled point
  low: string;
  high: string;
  caption: string;
};
export type Ranking = { kind: "ranking"; values: number[]; min: number; max: number };

// Preserve sequence positions and endpoints. Retain the min and max in each
// interior bucket so a one-row spike doesn't disappear between samples.
export function sampleIndices(values: number[]): number[] {
  if (values.length <= 24) return values.map((_, i) => i);
  const end = values.length - 1;
  const indices = [0];
  for (let b = 0; b < 11; b++) {
    const start = 1 + Math.floor((b * (end - 1)) / 11);
    const stop = 1 + Math.floor(((b + 1) * (end - 1)) / 11);
    let min = start,
      max = start;
    for (let i = start + 1; i < stop; i++) {
      if (values[i] < values[min]) min = i;
      if (values[i] > values[max]) max = i;
    }
    indices.push(Math.min(min, max));
    if (min !== max) indices.push(Math.max(min, max));
  }
  indices.push(end);
  return indices;
}

export function linePoints(
  values: number[],
  low: number,
  high: number,
  indices = sampleIndices(values),
): Line["points"] {
  const end = values.length - 1;
  const divisor = Number.isFinite(high - low) ? 1 : 2;
  const span = high / divisor - low / divisor;
  return indices.map((i) => [end ? i / end : 0, span ? (values[i] / divisor - low / divisor) / span : 0.5]);
}
