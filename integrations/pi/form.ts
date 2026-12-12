import { getSelectListTheme, type ExtensionAPI, type Theme } from "@earendil-works/pi-coding-agent";
import {
  Editor, Input, Key, type KeybindingsManager, matchesKey, Text, type TUI, truncateToWidth, wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { Type } from "typebox";
import {
  type Answer, answerIssue, type Field, fieldTypes, formInstructions, formPrompt, type FormSpec,
  initialAnswers, isChinese, reviewMessage,
} from "../shared/form.ts";
import { planForm } from "../shared/planner.ts";
import { calculate, growthIssue } from "../shared/preview.ts";
import { plain } from "../shared/snapshot.ts";
import { lineLines } from "./charts.ts";

const inputFields = new Set(["text", "textarea", "number", "date", "dateRange"]);
function display(value: Answer) {
  if (Array.isArray(value)) return value.join(" · ");
  if (typeof value === "boolean") return value ? "[✓]" : "[ ]";
  return plain(value ?? "", 160);
}

function parseInput(field: Field, raw: string): Answer {
  const value = raw.trim();
  if (!value) return undefined;
  if (field.type === "dateRange") return value.split(/\s+/u);
  if (field.type === "number") return /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : Number.NaN;
  return value;
}

// One component per call, mounted in Pi's editor slot. The draft never goes to
// the model, the session, a shell or a second TUI. Only the frozen review does.
class FormEditor {
  private answers: Answer[];
  private readonly zh: boolean;
  private index = 0;
  private option = 0;
  private input?: Input | Editor;
  private active = false;
  private review?: string;
  private scroll = 0;
  private error = "";
  private closed = false;
  private readonly abort = () => this.finish();

  constructor(
    private readonly form: FormSpec,
    private readonly tui: TUI,
    private readonly theme: Theme,
    private readonly kb: KeybindingsManager,
    private readonly done: (value: string | undefined) => void,
    private readonly signal?: AbortSignal,
  ) {
    this.zh = isChinese(form);
    this.answers = initialAnswers(form);
    this.move(0);
    signal?.addEventListener("abort", this.abort, { once: true });
    if (signal?.aborted) queueMicrotask(this.abort);
  }

  get focused() { return this.active; }
  set focused(value: boolean) {
    this.active = value;
    if (this.input) this.input.focused = value && !this.review;
  }
  invalidate() { this.input?.invalidate(); }
  dispose() {
    this.closed = true;
    this.signal?.removeEventListener("abort", this.abort);
  }
  private finish(text?: string) {
    if (this.closed) return;
    this.dispose();
    this.done(text);
  }
  private get field() { return this.form.fields[this.index]; }
  private move(index: number) {
    this.index = index;
    this.review = undefined;
    this.error = "";
    const field = this.field;
    const answer = this.answers[index];
    this.option = Math.max(0, field.options?.indexOf(String(answer ?? "")) ?? 0);
    this.input = undefined;
    if (!inputFields.has(field.type)) return;
    const raw = Array.isArray(answer) ? answer.join(" ") : String(answer ?? "");
    if (field.type === "textarea") {
      const editor = new Editor(this.tui, {
        borderColor: (s) => this.theme.fg("accent", s), selectList: getSelectListTheme(),
      });
      editor.setText(raw);
      this.input = editor;
    } else {
      this.input = new Input();
      this.input.setValue(raw);
    }
    this.input.focused = this.active;
  }
  private edit(data: string) {
    const input = this.input;
    if (!input) return;
    input.handleInput(data);
    const raw = input instanceof Input ? input.getValue() : input.getExpandedText();
    const clean = raw.split("\n").map((line) => plain(line, 1001)).join(input instanceof Input ? " " : "\n").slice(0, 1001);
    if (clean !== raw) {
      if (input instanceof Input) input.setValue(clean);
      else input.setText(clean);
    }
    this.answers[this.index] = parseInput(this.field, clean);
    this.error = answerIssue(this.field, this.answers[this.index], this.zh);
  }
  private adjust(direction: number) {
    const { type, options = [], min = 0, max = 100, step = 1 } = this.field;
    const current = this.answers[this.index];
    if (type === "slider") {
      const steps = Math.round((Number(current) - min) / step) + direction;
      const next = min + Math.max(0, steps) * step;
      if (next <= max + step * 1e-8) this.answers[this.index] = Number(Math.min(next, max).toPrecision(15));
    } else if (type === "switch" || type === "checkbox") {
      this.answers[this.index] = direction ? direction > 0 : !current;
    } else if (options.length) {
      if (current === undefined && type !== "multi" && direction) this.option = direction > 0 ? 0 : options.length - 1;
      else this.option = (this.option + direction + options.length) % options.length;
      if (type !== "multi") this.answers[this.index] = options[this.option];
      else if (!direction) {
        const selected = new Set(Array.isArray(current) ? current : []);
        const value = options[this.option];
        if (selected.has(value)) selected.delete(value);
        else selected.add(value);
        this.answers[this.index] = options.filter((v) => selected.has(v));
      }
    }
    this.error = "";
  }
  private inspect() {
    for (const [i, field] of this.form.fields.entries()) {
      const error = answerIssue(field, this.answers[i], this.zh);
      if (error) {
        if (i !== this.index) this.move(i);
        this.error = error;
        return;
      }
    }
    const result = this.form.preview && calculate(this.form.preview, this.answers, this.zh);
    if (this.form.preview && !result) {
      this.error = growthIssue(this.zh);
      return;
    }
    this.review = reviewMessage(this.form, this.answers, result?.summary, this.zh);
    this.scroll = 0;
    if (this.input) this.input.focused = false;
  }
  private advance(direction: number) {
    // Keep invalid numeric text in its real editor rather than ever displaying NaN.
    const value = this.answers[this.index];
    if (typeof value === "number" && !Number.isFinite(value)) {
      this.error = answerIssue(this.field, value, this.zh);
      return;
    }
    const next = this.index + direction;
    if (next === this.form.fields.length) this.inspect();
    else this.move((next + this.form.fields.length) % this.form.fields.length);
  }
  handleInput(data: string) {
    if (this.closed) return;
    const matches = (key: Parameters<KeybindingsManager["matches"]>[1]) => this.kb.matches(data, key);
    if (matches("tui.select.cancel")) return this.finish();
    if (this.review) {
      if (matchesKey(data, "y")) return this.finish(this.review);
      if (matches("tui.input.tab") || matchesKey(data, Key.shift("tab"))) this.move(this.index);
      else if (matches("tui.select.up")) this.scroll = Math.max(0, this.scroll - 1);
      else if (matches("tui.select.down")) this.scroll++;
    } else if (matchesKey(data, Key.ctrl("r"))) {
      this.answers = initialAnswers(this.form);
      this.move(0);
    } else if (matchesKey(data, Key.ctrl("s"))) this.inspect();
    else if (matchesKey(data, Key.shift("tab"))) this.advance(-1);
    else if (matches("tui.input.tab") || matches("tui.select.confirm")) this.advance(1);
    else if (this.input) this.edit(data);
    else if (matches("tui.select.up") || matchesKey(data, Key.left)) this.adjust(-1);
    else if (matches("tui.select.down") || matchesKey(data, Key.right)) this.adjust(1);
    else if (matchesKey(data, Key.space)) this.adjust(0);
    else if (matchesKey(data, Key.backspace) && this.field.options) {
      this.answers[this.index] = this.field.type === "multi" ? [] : undefined;
      this.error = "";
    }
    this.invalidate();
    this.tui.requestRender();
  }
  private renderReview(text: string, width: number) {
    const lines = text.split("\n").flatMap((s) => wrapTextWithAnsi(s, width));
    const height = Math.max(2, Math.min(14, this.tui.terminal.rows - 7));
    this.scroll = Math.min(this.scroll, Math.max(0, lines.length - height));
    const offset = lines.length > height ? `  ↑↓ ${this.scroll + 1}/${lines.length}` : "";
    return [
      this.theme.fg("accent", (this.zh ? "確認傳回對話的內容" : "Review answers") + offset),
      ...lines.slice(this.scroll, this.scroll + height),
      ...wrapTextWithAnsi(this.zh ? "y 送出 · Tab 修改 · Esc 取消" : "y Send · Tab Edit · Esc Cancel", width),
    ];
  }
  private renderControl(width: number) {
    const { type, options = [], min = 0, max = 100 } = this.field;
    const answer = this.answers[this.index];
    if (this.input) {
      const hint = { date: "YYYY-MM-DD", dateRange: "YYYY-MM-DD YYYY-MM-DD", textarea: "Ctrl+J ↵" };
      const label = hint[type as keyof typeof hint];
      return [...(label ? [this.theme.fg("muted", label)] : []), ...this.input.render(width)];
    }
    if (type === "slider") {
      const size = Math.max(3, Math.min(28, width - 9));
      const n = Math.round(((Number(answer) - min) / (max - min)) * size);
      return [`← ${"━".repeat(n)}●${"─".repeat(size - n)} → ${answer}`];
    }
    if (!options.length) return [`${display(answer)}  Space`];
    const start = Math.max(0, Math.min(this.option - 1, options.length - 4));
    const rows = options.slice(start, start + 4).map((name, i) => {
      const active = i + start === this.option;
      const checked = Array.isArray(answer) ? answer.includes(name) : answer === name;
      const mark = checked ? "[✓]" : "[ ]";
      const row = `${active ? "›" : " "} ${mark} ${name}`;
      return active ? this.theme.fg("accent", row) : row;
    });
    rows.push(`↑↓ ${this.option + 1}/${options.length} · Space · ⌫`);
    return rows;
  }
  render(width: number) {
    if (width < 8) return [truncateToWidth("…", width)];
    const fit = (line: string) => truncateToWidth(line, width);
    if (this.review) return this.renderReview(this.review, width).map(fit);
    const fields = this.form.fields;
    const lines = [this.theme.fg("accent", `${this.index + 1}/${fields.length} · ${this.form.title}`)];
    const start = Math.max(0, Math.min(this.index - 1, fields.length - 3));
    for (const [i, field] of fields.entries()) {
      if (i < start || i >= start + 3) continue;
      const title = `${field.label}${field.required ? " *" : ""}`;
      if (i === this.index) {
        lines.push(this.theme.bold(`› ${title}`), ...this.renderControl(width));
        if (this.error) lines.push(...wrapTextWithAnsi(this.theme.fg("error", this.error), width));
      } else lines.push(this.theme.fg("muted", `  ${title}: ${display(this.answers[i]) || "—"}`));
    }
    if (this.form.preview && fields.every((field, i) => !answerIssue(field, this.answers[i], this.zh))) {
      const result = calculate(this.form.preview, this.answers, this.zh);
      if (result?.line && result.total > 1 && this.tui.terminal.rows >= 20)
        lines.push(...lineLines(result.line, result.total, width));
      if (result) lines.push(...wrapTextWithAnsi(this.theme.fg("success", result.summary), width));
    }
    lines.push(this.theme.fg("warning", this.zh ? "請勿輸入敏感資料" : "No sensitive data"));
    const help = this.zh ? "Tab 下一欄 · ^S 預覽 · ^R 重設 · Esc 取消" : "Tab Next · ^S Review · ^R Reset · Esc Cancel";
    lines.push(...wrapTextWithAnsi(help, width));
    return lines.map(fit);
  }
}

export function registerForm(pi: ExtensionAPI) {
  pi.registerTool({
    name: "show_form", label: "Interactive form", exposure: "model-only", executionMode: "sequential",
    constrainedSampling: false,
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    description: formInstructions,
    promptSnippet: "Collect non-sensitive preferences, run a live growth or filter preview, and wait for reviewed answers in Pi.",
    promptGuidelines: ["Use show_form for interactive inputs. Continue only from confirmed answers. On cancellation stop; if no UI is available ask in chat instead."],
    parameters: Type.Object({
      form: Type.Object({
        title: Type.String(),
        fields: Type.Array(Type.Object({ type: Type.String({ enum: [...fieldTypes] }), label: Type.String() }, {
          additionalProperties: true, description: "Optional required, initial, options, min, max, step. Use string choices and ISO dates.",
        }), { minItems: 1, maxItems: 12 }),
        preview: Type.Optional(Type.Object({ kind: Type.String({ enum: ["growth", "filter"] }), unit: Type.String() }, { additionalProperties: true })),
      }, { additionalProperties: false }),
    }, { additionalProperties: false }),
    async execute(_id, args, signal, _update, ctx) {
      const form = await planForm(args.form, signal);
      const result = (status: string, text: string) => ({ content: [{ type: "text" as const, text }], details: { status } });
      if (ctx.mode !== "tui" || !ctx.ui?.custom) return result("unavailable", formPrompt(form));
      signal?.throwIfAborted();
      const text = await ctx.ui.custom<string | undefined>(
        (tui, theme, kb, done) => new FormEditor(form, tui, theme, kb, done, signal),
        { blocked: { kind: "question", message: form.title } },
      );
      if (!text || signal?.aborted) return result("cancelled", "Form cancelled. No answers were submitted.");
      return result("submitted", text);
    },
    renderCall(_args, theme) { return new Text(theme.fg("toolTitle", "Interactive form"), 0, 0); },
    renderResult(result, { expanded }, theme) {
      const part = result.content.find((c) => c.type === "text");
      const details = result.details as { status?: string } | undefined;
      if (details?.status === "submitted" && !expanded)
        return new Text(theme.fg("success", "Answers submitted · Ctrl+O"), 0, 0);
      return new Text((part?.text ?? "").split("\n").map((s) => plain(s, 4096)).join("\n"), 0, 0);
    },
  });
}
