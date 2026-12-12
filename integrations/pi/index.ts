import { getMarkdownTheme, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container, Markdown, Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { planReport } from "../shared/planner.ts";
import { type Card, plain, rowNote, type Snapshot } from "../shared/snapshot.ts";
import { registerForm } from "./form.ts";
import { chartLines, showRecords, summaryText } from "./snapshot.ts";

// Never interpret a data cell as Markdown. For punctuation that can change
// parser behavior (links, code, pipes, etc.), use a literal Text layout.
function records(columns: string[], rows: string[][]) {
  const literal = new Text(
    rows.map((row) => row.map((v, i) => `${columns[i]}: ${v}`).join(" · ")).join("\n"),
    0,
    0,
  );
  if ([...columns, ...rows.flat()].some((v) => /[`|\\]/u.test(v))) return literal;
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  const dataLine = (cells: string[]) => line(cells.map((v) => (v ? `\` ${v} \`` : "")));
  const source = [dataLine(columns), line(columns.map(() => "---")), ...rows.map(dataLine)].join("\n");
  const table = new Markdown(source, 0, 0, getMarkdownTheme());
  return {
    render: (width: number) => (width < columns.length * 12 ? literal : table).render(width),
    invalidate() {
      literal.invalidate();
      table.invalidate();
    },
  };
}

function chartComponent(card: Card, expanded: boolean) {
  const text = new Text("", 0, 0);
  let previousWidth: number | undefined;
  return {
    render(width: number) {
      if (width !== previousWidth) {
        text.setText(chartLines(card, width, expanded).join("\n"));
        previousWidth = width;
      }
      return text.render(width);
    },
    invalidate() {
      previousWidth = undefined;
      text.invalidate();
    },
  };
}

export default function register(pi: ExtensionAPI) {
  registerForm(pi);
  pi.registerTool({
    name: "show_report",
    label: "Inline report",
    // Nested codemode calls do not get a transcript row of their own.
    exposure: "model-only",
    constrainedSampling: false,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    description:
      'Display a small agent-ui-render compact JSON report inside Pi. Prefer one view per call. v1 example: {"version":1,"t":"Sales","d":[["sales",[["month","s"],["revenue","cur","USD"]],[["Jan",10],["Feb",12]]]],"v":[["t",0,0,[1]]]}. Use t for trends, b for comparisons, r for records, m for literal metrics. Preview: 5 blocks, 10 rows, 4 columns each.',
    promptSnippet: "Show a validated metric, trend, ranking or detail table inline in this conversation.",
    promptGuidelines: [
      "Use show_report for conversational data questions instead of generating HTML unless the user requests an export. Select one view that answers the question: a literal metric for one number, a trend over time, a single-measure comparison for a descending ranking, or records for details. Do not add a duplicate table to a trend or ranking.",
      "For show_report follow-ups, preserve the requested scope and recompute from the original source, not the clipped card. Aggregate one row per category before ranking. Ask for missing dimensions; do not invent values.",
    ],
    parameters: Type.Object({
      report: Type.Object(
        { version: Type.Integer() },
        {
          additionalProperties: true,
          description: "Compact report object; t=title, s=summary, d=datasets, m=metrics, v=views.",
        },
      ),
    }),
    async execute(_id, { report }, signal) {
      const details = await planReport(report, signal);
      return { content: [{ type: "text", text: summaryText(details) }], details };
    },
    renderCall(_args, theme) {
      return new Text(theme.fg("toolTitle", "Inline report"), 0, 0);
    },
    renderResult(result, { expanded, isPartial }, theme) {
      if (isPartial) return new Text(theme.fg("muted", "Planning report…"), 0, 0);
      const s = result.details as Snapshot | undefined;
      if (s?.version !== 1 || !Array.isArray(s.cards)) {
        const message = result.content.find((c) => c.type === "text");
        return new Text(plain(message?.text || "No preview available.", 1000), 0, 0);
      }
      const box = new Container();
      const add = (value: string) => box.addChild(new Text(value, 0, 0));
      add(theme.bold(s.title));
      if (s.summary) add(s.summary);
      const visible = s.cards.slice(0, expanded ? s.cards.length : 3);
      for (const c of visible) {
        add(theme.fg("accent", c.title));
        if (c.text) add(c.text);
        if (c.chart) box.addChild(chartComponent(c, expanded));
        if (!showRecords(c, expanded)) continue;
        const rows = c.rows?.slice(0, expanded ? c.rows.length : 3) ?? [];
        if (rows.length && c.columns?.length) box.addChild(records(c.columns, rows));
        const note = rowNote(c, rows.length);
        if (note) add(theme.fg("muted", note));
      }
      if (visible.length < s.cards.length)
        add(theme.fg("muted", `${s.cards.length - visible.length} more blocks on expand`));
      if (s.omittedBlocks) add(theme.fg("muted", `${s.omittedBlocks} additional blocks not previewed.`));
      return box;
    },
  });
}
