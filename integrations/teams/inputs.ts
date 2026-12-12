import { type Answer, answerIssue, type Field, type ValidatedForm } from "../shared/form.ts";

// Four fields keep even long 20-choice fields inside the card budget.
export const pageSize = 4;

function fields(form: ValidatedForm, page: number) {
  return form.fields.slice(page * pageSize, (page + 1) * pageSize);
}

function numberLabel(field: Field, zh: boolean) {
  const { min, max } = field;
  const step = field.step ?? (field.type === "slider" ? 1 : undefined);
  const hint = [
    min !== undefined && `${zh ? "最小" : "min"} ${min}`,
    max !== undefined && `${zh ? "最大" : "max"} ${max}`,
    step && `${zh ? "間隔" : "step"} ${step}`,
  ].filter(Boolean).join(" · ");
  return hint ? `${field.label} (${hint})` : field.label;
}

// Use indices so a comma in an option label cannot change a multi-selection.
function choices(type: Field["type"], options: string[], answer: Answer) {
  const selected = Array.isArray(answer) ? answer : [answer];
  const indices = options.flatMap((item, n) => selected.includes(item) ? [n] : []);
  return {
    type: "Input.ChoiceSet", wrap: true, isMultiSelect: type === "multi",
    style: type === "select" ? "compact" : "expanded",
    choices: options.map((title, n) => ({ title, value: String(n) })),
    ...(indices.length && { value: indices.join(",") }),
  };
}

function fieldLabel(field: Field, id: string, zh: boolean) {
  const required = field.required || field.type === "slider";
  return {
    id, label: field.label,
    ...(required && { isRequired: true, errorMessage: zh ? "請填寫此欄。" : "Complete this field." }),
  };
}

function inputs(field: Field, id: string, answer: Answer, zh: boolean): object[] {
  const common = fieldLabel(field, id, zh);
  if (field.options) return [{ ...common, ...choices(field.type, field.options, answer) }];
  if (field.type === "dateRange") {
    const suffixes = zh ? ["開始", "結束"] : ["Start", "End"];
    return suffixes.map((suffix, i) => ({
      type: "Input.Date", ...common, id: i === 0 ? id : `${id}End`, label: `${field.label} · ${suffix}`,
      ...(Array.isArray(answer) && { value: answer[i] }),
    }));
  }
  const value = answer === undefined ? {} : { value: answer };
  switch (field.type) {
    case "checkbox":
    case "switch":
      return [{ type: "Input.Toggle", ...common, title: zh ? "是" : "Yes", value: String(answer), wrap: true }];
    case "date": return [{ type: "Input.Date", ...common, ...value }];
    case "number":
    case "slider":
      return [{ type: "Input.Number", ...common, ...value, min: field.min, max: field.max, label: numberLabel(field, zh) }];
    case "text":
    case "textarea": {
      const multi = field.type === "textarea";
      return [{ type: "Input.Text", ...common, ...value, isMultiline: multi, maxLength: multi ? 1000 : 160 }];
    }
    default: throw new Error("Missing validated choices");
  }
}

export function controls(form: ValidatedForm, page: number, answers: Answer[], zh: boolean): object[] {
  return fields(form, page).flatMap((field, i) => {
    const index = page * pageSize + i;
    return inputs(field, `f${index}`, answers[index], zh);
  });
}

function choiceAnswer(options: string[], multi: boolean, value: string) {
  const keys = multi ? value.split(",") : [value];
  const answers = keys.map((key) => {
    if (!/^(0|[1-9]\d?)$/.test(key)) throw new Error();
    const option = options[Number(key)];
    if (option === undefined) throw new Error();
    return option;
  });
  return multi ? answers : answers[0];
}

function inputText(raw: unknown, limit: number) {
  if (typeof raw !== "string" || raw.length > limit) throw new Error();
  return raw.replaceAll("\r\n", "\n").trim();
}

function parse(field: Field, raw: unknown, end: unknown): Answer {
  if (field.type === "checkbox" || field.type === "switch") {
    if (raw !== "true" && raw !== "false") throw new Error();
    return raw === "true";
  }
  if (field.type === "dateRange") {
    const dates = [inputText(raw, 10), inputText(end, 10)];
    return dates.some(Boolean) ? dates : undefined;
  }
  const numeric = field.type === "number" || field.type === "slider";
  if (numeric && typeof raw === "number") return raw;
  const value = inputText(raw, field.type === "textarea" ? 1000 : 160);
  if (!value) return undefined;
  if (field.options) return choiceAnswer(field.options, field.type === "multi", value);
  if (!numeric) return value;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) throw new Error();
  return Number(value);
}

// No implicit defaults or partial page updates. Clients may omit empty optional
// controls; an omitted value is empty, never the original answer.
export function submitted(form: ValidatedForm, page: number, inputs: Record<string, unknown>, zh: boolean): Answer[] | string {
  const invalid = zh ? "欄位或選項格式錯誤，請重新填寫本頁。" : "Check the fields and retry this page.";
  const answers: Answer[] = [];
  const allowed = new Set<string>();
  for (const [i, field] of fields(form, page).entries()) {
    const id = `f${page * pageSize + i}`;
    allowed.add(id);
    if (field.type === "dateRange") allowed.add(`${id}End`);
    try {
      const read = (key: string) => Object.hasOwn(inputs, key) ? inputs[key] : "";
      const answer = parse(field, read(id), read(`${id}End`));
      const issue = answerIssue(field, answer, zh);
      if (issue) return `${field.label}: ${issue}`;
      answers.push(answer);
    } catch {
      return invalid;
    }
  }
  return Object.keys(inputs).every((key) => allowed.has(key)) ? answers : invalid;
}
