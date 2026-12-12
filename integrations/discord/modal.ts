import { answerIssue, type Answer, type Field, type FormSpec, isChinese } from "../shared/form.ts";

export const pageSize = 5;

function clipped(s: string, limit: number) {
  if (s.length <= limit) return s;
  return `${s.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "")}…`;
}

function hint(field: Field) {
  if (field.type === "dateRange") return "YYYY-MM-DD / YYYY-MM-DD";
  if (field.type === "date") return "YYYY-MM-DD";
  return [
    field.min !== undefined && `min ${field.min}`,
    field.max !== undefined && `max ${field.max}`,
    (field.step || field.type === "slider") && `step ${field.step ?? 1}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function control(field: Field, answer: Answer, custom_id: string) {
  const required = Boolean(field.required) || field.type === "slider";
  if (field.options) {
    const selected = Array.isArray(answer) ? answer : [answer];
    return {
      type: 3,
      custom_id,
      required,
      min_values: required ? 1 : 0,
      max_values: field.type === "multi" ? field.options.length : 1,
      options: field.options.map((label, i) => ({
        label,
        value: String(i),
        default: selected.includes(label),
      })),
    };
  }
  if (field.type === "checkbox" || field.type === "switch") {
    return { type: 23, custom_id, default: answer === true };
  }
  const value = Array.isArray(answer) ? answer.join(" / ") : String(answer ?? "");
  const placeholder = hint(field);
  return {
    type: 4,
    custom_id,
    required,
    style: field.type === "textarea" ? 2 : 1,
    max_length: field.type === "textarea" ? 1000 : 160,
    ...(value && { value }),
    ...(placeholder && { placeholder }),
  };
}

function fields(form: FormSpec, page: number) {
  return form.fields.slice(page * pageSize, (page + 1) * pageSize);
}

export function modal(form: FormSpec, page: number, answers: Answer[], custom_id: string) {
  const pages = Math.ceil(form.fields.length / pageSize);
  const prefix = pages > 1 ? `${page + 1}/${pages} · ` : "";
  const components = fields(form, page).map((field, i) => {
    const index = page * pageSize + i;
    const long = field.label.length > 45;
    const description = long ? field.label : hint(field);
    return {
      type: 18,
      label: long ? `#${index + 1}` : field.label,
      ...(description && { description }),
      component: control(field, answers[index], `f${index}`),
    };
  });
  return { type: 9, data: { custom_id, title: clipped(prefix + form.title, 45), components } };
}

type Submitted = { type?: unknown; custom_id?: unknown; value?: unknown; values?: unknown };

function invalid(): never {
  throw new Error("Invalid component response");
}

function choices(field: Field, input: Submitted): Answer {
  const values = input.values;
  if (!field.options || input.type !== 3 || !Array.isArray(values) || values.length > field.options.length)
    return invalid();
  const answers = values.map((key) => {
    if (typeof key !== "string" || !/^(0|[1-9]\d?)$/.test(key)) return invalid();
    return field.options?.[Number(key)] ?? invalid();
  });
  if (field.type === "multi") return answers;
  if (answers.length > 1) return invalid();
  return answers[0];
}

function parse(field: Field, input: Submitted): Answer {
  if (field.options) return choices(field, input);
  if (field.type === "checkbox" || field.type === "switch") {
    if (input.type !== 23 || typeof input.value !== "boolean") return invalid();
    return input.value;
  }
  if (
    input.type !== 4 ||
    typeof input.value !== "string" ||
    input.value.length > (field.type === "textarea" ? 1000 : 160)
  )
    return invalid();
  const value = input.value.replaceAll("\r\n", "\n").trim();
  if (!value) return undefined;
  if (field.type === "dateRange") return value.split(/\s*\/\s*/);
  if (field.type === "slider" || field.type === "number") {
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return invalid();
    return Number(value);
  }
  return value;
}

// Only accept complete submissions for this exact page. A missing control is
// not consent to its initial value. Never partially commit a malformed page.
export function submitted(form: FormSpec, page: number, components: unknown): Answer[] {
  const current = fields(form, page);
  if (!Array.isArray(components) || components.length !== current.length) throw new Error("Incomplete page");
  return current.map((field, i) => {
    const label = components[i];
    if (label?.type !== 18 || label.component?.custom_id !== `f${page * pageSize + i}`) {
      throw new Error("Unexpected field");
    }
    const answer = parse(field, label.component);
    const issue = answerIssue(field, answer, isChinese(form));
    if (issue) throw new Error(issue);
    return answer;
  });
}
