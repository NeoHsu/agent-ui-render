import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Snapshot } from "../../shared/snapshot.ts";
import { connect, details, filters, forecast, ranking, trend, trip } from "./fixture.ts";

function firstCard(result: { _meta?: Record<string, unknown> }) {
  const snapshot = result._meta?.snapshot as Snapshot | undefined;
  if (!snapshot?.cards.length) throw new Error("Missing report card");
  return snapshot.cards[0];
}

let host: Awaited<ReturnType<typeof connect>>;
beforeAll(async () => {
  host = await connect();
});
afterAll(async () => {
  await host.close();
});

test("MCP discovery binds both read-only tools to one static, self-contained UI", async () => {
  const { tools } = await host.client.listTools();
  const { resources } = await host.client.listResources();
  expect(tools.map((t) => t.name).sort()).toEqual(["show_form", "show_report"]);
  expect(resources).toHaveLength(1);
  const { uri } = resources[0];
  for (const tool of tools) {
    expect(tool.annotations?.readOnlyHint).toBe(true);
    expect(tool.annotations?.openWorldHint).toBe(false);
    expect(tool._meta?.ui).toMatchObject({ resourceUri: uri, visibility: ["model"] });
  }
  const { contents } = await host.client.readResource({ uri });
  const widget = contents[0];
  expect(widget.mimeType).toBe("text/html;profile=mcp-app");
  expect(widget._meta?.ui).toMatchObject({
    csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
  });
  if (!("text" in widget)) throw new Error("Expected an HTML resource");
  expect(widget.text).toContain("default-src 'none'");
  expect(widget.text).not.toContain("<script src=");
  expect(widget.text).not.toContain("雲端");
});

test("three separate MCP results keep exact periods, units and full-source order without terminal graphics", async () => {
  const results = await Promise.all([trend, ranking, details].map(host.call));
  const [line, bars, table] = results.map((r) => {
    expect(r.isError).not.toBe(true);
    expect(JSON.stringify(r.content)).toContain("USD");
    expect(JSON.stringify(r.content)).not.toMatch(/[█\u2801-\u28ff]/u);
    expect(JSON.stringify(r.structuredContent)).not.toContain("points");
    const data = r.structuredContent;
    if (!data || typeof data !== "object" || !("views" in data)) throw new Error("Missing structured views");
    expect(data.views).toHaveLength(1);
    return firstCard(r);
  });
  expect(line.chart).toMatchObject({
    kind: "line",
    labels: [
      ["2026-01", "100,000"],
      ["2026-02", "120,000"],
      ["2026-03", "140,000"],
    ],
  });
  expect(bars.chart).toMatchObject({ kind: "ranking", values: [35000, 7000, 3000, -5000] });
  expect(bars.rows?.[0][0]).toBe("雲端");
  // A client that projects only structuredContent must retain the facts even
  // when it doesn't pass through content or the private widget snapshot.
  expect(results[0].structuredContent).toMatchObject({
    views: [{ kind: "trend", rows: [["2026-01", "100,000"], ["2026-02", "120,000"], ["2026-03", "140,000"]] }],
  });
  expect(results[1].structuredContent).toMatchObject({ views: [{ kind: "ranking", rows: bars.rows }] });
  expect(results[2].structuredContent).toMatchObject({ views: [{ kind: "records", rows: table.rows }] });
  expect(table.chart).toBeUndefined();
  expect(table.rows).toEqual([
    ["雲端", "60,000", "95,000"],
    ["服務", "15,000", "22,000"],
    ["配件", "5,000", "8,000"],
  ]);
});

test("Rust diagnostics are recoverable tool errors; no stale widget or raw data", async () => {
  for (const report of [
    { version: 1, t: "<script>no</script>" },
    { version: 1, v: [["r", 99]] },
    { version: 1, schema: "ui.spec" },
    { version: 1, t: "x".repeat(270000) },
    { version: 1, d: [["sales", "ref", "example"]], v: [["r", 0]] },
  ]) {
    const failure = await host.call(report);
    expect(failure.isError).toBe(true);
    expect(failure._meta?.snapshot).toBeUndefined();
    expect(JSON.stringify(failure.content).length).toBeLessThan(1200);
  }
  const ok = await host.call({ version: 1, m: [["Revenue", 140000, "cur", "USD"]] });
  expect(JSON.stringify(ok.content)).toContain("140,000 USD");
});

test("projections, advanced fallback and panels use bounded snapshots only", async () => {
  const projected = await host.call({
    version: 1,
    d: [
      [
        "sales",
        [
          ["item", "s"],
          ["internal", "s"],
        ],
        Array.from({ length: 15 }, (_, i) => [`item${i}`, "private-cell"]),
      ],
    ],
    v: [["r", 0, [0]]],
  });
  expect(JSON.stringify(projected)).not.toContain("private-cell");
  expect(firstCard(projected).rows).toHaveLength(10);
  const advanced = JSON.parse(
    readFileSync(new URL("../../../examples/v2-chart-showcase.input.json", import.meta.url), "utf8"),
  );
  const result = await host.call(advanced);
  expect(JSON.stringify(result.content)).toContain("chart not drawn inline");
  expect(JSON.stringify(result)).not.toContain("vega-lite");
  const panel = await host.call({ version: 3, panels: [["q1", "Quarter 1", { m: [["Total", 5]] }]] });
  expect(JSON.stringify(panel.content)).toContain("Quarter 1 · Total");
});

test("forms return reviewed definitions, not user answers or report snapshots", async () => {
  for (const form of [trip, forecast, filters]) {
    const response = await host.form(form);
    expect(response.isError).not.toBe(true);
    expect(response._meta?.form).toEqual(form);
    expect(response._meta?.snapshot).toBeUndefined();
    const part = response.content[0];
    if (part.type !== "text") throw new Error("Missing text prompt");
    expect(response.structuredContent).toEqual({ title: form.title, awaitingInput: true, prompt: part.text });
    for (const field of form.fields) expect(part.text).toContain(field.label);
    expect(part.text).toContain("Do not use defaults as answers");
    expect(part.text).not.toMatch(/140000|2026-01-01/);
  }
});

test("a structured-only client can ask for inputs without treating defaults as answers", async () => {
  const { structuredContent } = await host.form({
    title: "Travel",
    fields: [
      { type: "text", label: "City", required: true, initial: "UnconfirmedCity" },
      { type: "multi", label: "Interests", options: ["Food", "Art"] },
      { type: "slider", label: "Budget", min: 0, max: 100, step: 5, initial: 75 },
    ],
  });
  const text = JSON.stringify(structuredContent);
  expect(text).toContain("City * [text]");
  expect(text).toContain("Interests [multi] (Food / Art)");
  expect(text).toContain("Budget [slider] (min 0 / max 100 / step 5)");
  expect(text).not.toMatch(/UnconfirmedCity|75|initial|"answers"/);
});

test("large choice lists keep all questions within the fallback budget without splitting options", async () => {
  const options = Array.from({ length: 20 }, (_, i) => `long-choice-${i}-${"x".repeat(35)}`);
  const fields = Array.from({ length: 12 }, (_, i) => ({ type: "select", label: `Question ${i}`, options }));
  const response = await host.form({ title: "Preferences", fields });
  const prompt = JSON.stringify(response.structuredContent);
  expect(prompt.length).toBeLessThan(2000);
  expect(prompt).toContain("Question 11 [select] (20 choices");
  expect(prompt).not.toContain("long-choice");
});

test("form schema and Rust reject actions, unsafe labels, impossible inputs and broken local bindings", async () => {
  for (const form of [
    { ...trip, action: "post" },
    { ...trip, title: "<script>bad()</script>" },
    { ...trip, fields: [{ type: "password", label: "Code" }] },
    { ...trip, fields: [{ type: "text", label: "X", onClick: "run" }] },
    { ...trip, fields: [{ type: "text", label: "X\u202eD" }] },
    { ...trip, fields: [{ type: "dateRange", label: "D", initial: ["2026-04-01", "2026-02-01"] }] },
    { ...trip, fields: [{ type: "date", label: "D", initial: "2026-02-29" }] },
    { ...trip, fields: [{ type: "radio", label: "D", options: ["X", "X"] }] },
    { ...trip, fields: [{ type: "number", label: "Amount", min: 1, step: 3, initial: 0 }] },
    { ...trip, fields: [trip.fields[0], trip.fields[0]] },
    { ...trip, fields: Array.from({ length: 13 }, (_, i) => ({ type: "text", label: String(i) })) },
    { ...forecast, preview: { ...forecast.preview, rate: 0 } },
    { ...forecast, preview: { ...forecast.preview, months: 55 } },
    { ...forecast, preview: { ...forecast.preview, formula: "bad" } },
    { ...filters, preview: { ...filters.preview, category: 1 } },
    { ...filters, preview: { ...filters.preview, rows: [["2026-05-01", "unknown", 2]] } },
    { ...filters, preview: { ...filters.preview, rows: Array(501).fill(filters.preview.rows[0]) } },
    { ...trip, title: "x".repeat(66000) },
  ]) {
    const failure = await host.form(form);
    expect(failure.isError).toBe(true);
    expect(failure._meta?.form).toBeUndefined();
    expect(JSON.stringify(failure.content).length).toBeLessThan(1200);
  }
  expect((await host.form(trip)).isError).not.toBe(true);
});

test("loopback boundary rejects unrelated paths, origins and oversized HTTP messages", async () => {
  const port = Number(host.url.port);
  expect((await fetch(`http://127.0.0.1:${port}/mcp`)).status).toBe(405);
  expect((await fetch(`http://127.0.0.1:${port}/file`)).status).toBe(404);
  expect(
    (
      await fetch(`http://127.0.0.1:${port}/mcp`, {
        method: "POST",
        headers: { Origin: "https://other.example" },
      })
    ).status,
  ).toBe(403);
  expect(
    (await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", body: "x".repeat(330000) })).status,
  ).toBe(413);
  for (const body of ["not JSON", "[]"]) {
    expect((await fetch(`http://127.0.0.1:${port}/mcp`, { method: "POST", body })).status).toBe(400);
  }
});
