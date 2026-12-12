import type { Line, Ranking } from "../shared/series.ts";
import { type Card, rowNote, type Snapshot } from "../shared/snapshot.ts";

// Data is literal text, never markup. Geometry uses only numeric coordinates.
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function trend(line: Line, total: number) {
  const figure = element("figure");
  const points = line.points;
  if (points.length < 2) {
    figure.append(element("strong", line.caption, "value"));
    return figure;
  }
  const readout = element("output");
  const plot = element("div", undefined, "plot");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "polyline");
  path.setAttribute("points", points.map(([x, y]) => `${x * 100},${(1 - y) * 100}`).join(" "));
  path.setAttribute("vector-effect", "non-scaling-stroke");
  svg.append(path);
  plot.append(svg);
  const dots = points.map(([x, y]) => {
    const dot = element("span", undefined, "dot");
    dot.style.left = `${100 * x}%`;
    dot.style.bottom = `${100 * y}%`;
    plot.append(dot);
    return dot;
  });
  const slider = element("input");
  slider.type = "range";
  slider.min = "0";
  slider.max = String(points.length - 1);
  slider.setAttribute("aria-label", "Explore trend points");
  function select(i: number) {
    const [name, value] = line.labels[i];
    slider.value = String(i);
    slider.setAttribute("aria-valuetext", `${name}: ${value}`);
    readout.replaceChildren(element("strong", value, "value"), element("span", name));
    for (const [j, dot] of dots.entries()) dot.classList.toggle("selected", i === j);
  }
  slider.addEventListener("input", () => select(slider.valueAsNumber));
  // Sampled positions can be uneven. Use their real sequence positions rather
  // than assuming that the native range control's step width matches the line.
  function nearest(event: PointerEvent) {
    const bounds = plot.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    select(points.reduce((best, [t], i) => (Math.abs(t - x) < Math.abs(points[best][0] - x) ? i : best), 0));
  }
  slider.addEventListener("pointermove", nearest);
  slider.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    slider.focus();
    nearest(event);
  });
  select(points.length - 1);
  plot.append(slider);
  const axis = element("figcaption", undefined, "axis");
  const ticks = points.length <= 3 ? line.labels : [line.labels[0], line.labels[line.labels.length - 1]];
  for (const [name, value] of ticks) {
    const tick = element("span", name);
    tick.append(element("b", value));
    axis.append(tick);
  }
  figure.append(readout, plot, axis);
  if (points.length < total) figure.append(element("small", `${points.length} of ${total} points plotted`));
  return figure;
}

function ranking(chart: Ranking, rows: string[][]) {
  const list = element("ol");
  // Scale once for both signs, including rows outside the preview.
  const scale = Math.max(-chart.min, chart.max) || 1;
  const span = chart.max / scale - chart.min / scale || 1;
  const zero = (-chart.min / scale / span) * 100;
  for (const [i, [name, value]] of rows.entries()) {
    const amount = chart.values[i];
    const length = (amount / scale / span) * 100;
    const row = element("li");
    const track = element("span", undefined, "track");
    const origin = element("span", undefined, "origin");
    origin.style.left = `${zero}%`;
    const bar = element("span", undefined, amount < 0 ? "bar negative" : "bar");
    bar.style.left = `${zero + Math.min(0, length)}%`;
    bar.style.width = `${Math.abs(length)}%`;
    track.append(bar, origin);
    row.append(element("span", name), track, element("b", `${amount > 0 ? "+" : ""}${value}`));
    list.append(row);
  }
  return list;
}

function records(columns: string[], rows: string[][]) {
  const wrapper = element("div", undefined, "records");
  const table = element("table");
  const header = table.createTHead().insertRow();
  for (const name of columns) {
    const cell = element("th", name);
    cell.scope = "col";
    header.append(cell);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  wrapper.append(table);
  return wrapper;
}

function renderCard(card: Card) {
  const section = element("section");
  if (card.title !== "table" || !card.columns) section.append(element("h2", card.title));
  if (card.text) section.append(element("p", card.text, card.metric ? "value" : undefined));
  const rows = card.rows ?? [];
  if (card.chart?.kind === "line") {
    section.append(trend(card.chart, card.totalRows ?? 0));
    return section;
  }
  if (card.chart?.kind === "ranking") section.append(ranking(card.chart, rows));
  else if (card.columns && rows.length) section.append(records(card.columns, rows));
  const note = rowNote(card, rows.length);
  if (note) section.append(element("small", note));
  return section;
}

export function renderReport(snapshot: Snapshot) {
  const report = document.createDocumentFragment();
  report.append(element("h1", snapshot.title));
  if (snapshot.summary) report.append(element("p", snapshot.summary));
  for (const card of snapshot.cards) report.append(renderCard(card));
  if (snapshot.omittedBlocks)
    report.append(element("small", `${snapshot.omittedBlocks} additional blocks not previewed.`));
  return report;
}
