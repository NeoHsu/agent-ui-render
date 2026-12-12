// The portable contract has no host SDK, DOM or Node runtime dependency.
// The Rust bridge validates the definition; the local renderer validates edits.
export const fieldTypes = ["text", "textarea", "number", "slider", "select", "radio", "multi", "checkbox", "switch", "date", "dateRange"] as const;
export type Answer = string | string[] | boolean | number | undefined;
export type Field = {
  type: typeof fieldTypes[number];
  label: string;
  required?: boolean;
  initial?: Answer;
  options?: string[];
  min?: number;
  max?: number;
  step?: number;
};
// Compile-time boundary for host integrations. A type assertion is not a
// substitute for planForm on the trusted side of an application.
declare const validated: unique symbol;
export type ValidatedForm = FormSpec & { readonly [validated]: true };
export type FormSpec = {
  title: string;
  fields: Field[];
  preview?:
    | { kind: "growth"; unit: string; base: number; rate: number; months: number }
    | { kind: "filter"; unit: string; category?: number; range?: number; rows: [string, string, number][] };
};

export const formInstructions = `Show an interactive form to collect preferences or change assumptions locally. Not for secrets, credentials, personal identifiers, external actions or data writes. Use the user's language. 1–12 fields with unique label, type (${fieldTypes.join(", ")}), optional required and initial. Example form: {"title":"Trip","fields":[{"type":"dateRange","label":"Dates","required":true},{"type":"multi","label":"Interests","options":["Food","Art"]}]}. Slider needs min, max, initial. For a monthly forecast use fields [number, slider, select] with initial amounts, rate (-100 to 100) and month strings like "6", plus preview:{"kind":"growth","base":0,"rate":1,"months":2,"unit":"USD"}. For filtering use preview:{"kind":"filter","category":0,"range":1,"unit":"USD","rows":[["2026-01-01","A",42]]} with choice and/or dateRange field indexes and all source rows (max 500). No formulas, HTML, actions or submit targets. Wait for explicit user answers before proceeding; defaults are not answers.`;

export function formPrompt(form: FormSpec) {
  // Text-only clients still need to know which inputs are required, how to
  // answer and which choices are available. Never include defaults or rows.
  const lines = form.fields.map(({ label, type, required, options, min, max, step }) => {
    const field = `${label}${required ? " *" : ""} [${type}]`;
    const details = options ?? [
      min !== undefined && `min ${min}`,
      max !== undefined && `max ${max}`,
      step !== undefined && `step ${step}`,
    ].filter(Boolean);
    const line = details.length ? `${field} (${details.join(" / ")})` : field;
    if (line.length <= 144) return line;
    // Mark clipping without displaying a partial choice as a valid answer.
    if (options) return `${field} (${options.length} choices; see full list in tool input)`;
    return `${field} (see bounds in tool input)`;
  });
  return `${form.title}\n${lines.join("\n")}\nAwaiting user input. If the form is unavailable, ask for these fields in chat. Do not use defaults as answers.`;
}

export function isChinese(form: FormSpec) {
  return /\p{Script=Han}/u.test([form.title, ...form.fields.map((f) => f.label)].join(""));
}

export function initialAnswers(form: FormSpec): Answer[] {
  return form.fields.map((field) => {
    if (Array.isArray(field.initial)) return [...field.initial];
    if (field.type === "checkbox" || field.type === "switch") return field.initial ?? false;
    if (field.type === "multi") return [];
    return field.initial ?? undefined;
  });
}

function validDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000")) return false;
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

export function answerIssue(field: Field, value: Answer, zh: boolean): string {
  const invalid = zh ? "請檢查欄位格式。" : "Check the field format.";
  if (value === undefined || value === false || value === "" || (Array.isArray(value) && !value.length)) {
    if (field.required || field.type === "slider") return zh ? "請填寫或選擇此欄。" : "Complete this field.";
    if (value === undefined) return "";
  }
  switch (field.type) {
    case "checkbox":
    case "switch": return typeof value === "boolean" ? "" : invalid;
    case "number":
    case "slider": {
      const min = field.min ?? -1e12;
      const max = field.max ?? 1e12;
      if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max)
        return zh ? `請輸入 ${min} 到 ${max} 的數值。` : `Enter a number from ${min} to ${max}.`;
      const step = field.step ?? (field.type === "slider" ? 1 : undefined);
      if (step) {
        const n = (value - min) / step;
        if (Math.abs(n - Math.round(n)) >= 1e-6) return zh ? `從 ${min} 起，每次遞增 ${step}。` : `Use steps of ${step} from ${min}.`;
      }
      return "";
    }
    case "date": return typeof value === "string" && validDate(value) ? "" : "YYYY-MM-DD";
    case "dateRange":
      if (!Array.isArray(value) || value.length !== 2 || !value.every(validDate) || value[0] > value[1])
        return zh ? "請填完整日期，結束日不能早於開始日。" : "Enter both dates in chronological order.";
      return "";
    case "multi": return Array.isArray(value) && new Set(value).size === value.length && value.every((v) => field.options?.includes(v)) ? "" : invalid;
    case "select":
    case "radio": return typeof value === "string" && field.options?.includes(value) ? "" : invalid;
    case "text":
    case "textarea": {
      const limit = field.type === "text" ? 160 : 1000;
      if (typeof value !== "string") return invalid;
      if (value.length > limit) return zh ? `最多 ${limit} 字。` : `Limit: ${limit} characters.`;
      return /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u.test(field.type === "textarea" ? value.replaceAll("\n", "") : value) ? invalid : "";
    }
  }
}

// No extra hidden prompt, metadata, form definition or source rows on submit.
export function reviewMessage(form: FormSpec, answers: Answer[], summary: string | undefined, zh: boolean) {
  const lines = [zh ? "請依以下表單資料繼續剛才的對話。" : "Please continue using these form answers.", form.title];
  for (const [i, answer] of answers.entries()) {
    if (answer === undefined || (Array.isArray(answer) && !answer.length)) continue;
    let value = JSON.stringify(answer);
    if (answer === true) value = zh ? "是" : "Yes";
    if (answer === false) value = zh ? "否" : "No";
    lines.push(`${form.fields[i].label}: ${value}`);
  }
  if (summary) lines.push(summary);
  return lines.join("\n");
}
