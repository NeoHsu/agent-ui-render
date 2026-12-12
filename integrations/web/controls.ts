import { type Answer, type Field, answerIssue } from "../shared/form.ts";
import { element } from "./report.ts";

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type ReadAnswer = () => Answer;

function scalar(field: Field, title: HTMLElement): Control {
  const { type, initial } = field;
  const input = element("input");
  if (type === "slider") input.type = "range";
  else if (type === "number" || type === "text" || type === "date") input.type = type;
  else throw new Error("Unsupported field");
  if (type === "slider" || type === "number") {
    input.min = String(field.min ?? -1e12);
    input.max = String(field.max ?? 1e12);
    input.step = String(field.step ?? (type === "slider" ? 1 : "any"));
  } else if (type === "date") input.max = "9999-12-31";
  else input.maxLength = 160;
  input.value = String(initial ?? "");
  if (type === "slider") {
    const value = element("b");
    const update = () => {
      value.textContent = field.label.includes("%") ? `${input.value}%` : input.value;
    };
    title.append(value);
    input.addEventListener("input", update);
    update();
  }
  return input;
}

function choices(field: Field, key: string, group: HTMLElement, title: HTMLElement): ReadAnswer {
  const { type, label, initial } = field;
  const toggle = type === "switch" || type === "checkbox";
  const items = element("div", undefined, "choices");
  if (toggle) title.remove();
  const inputs = (toggle ? [label] : (field.options ?? [])).map((caption) => {
    const item = element("label", undefined, "choice");
    const input = element("input");
    input.type = type === "radio" ? "radio" : "checkbox";
    input.name = key;
    input.value = caption;
    input.checked = Array.isArray(initial) ? initial.includes(caption) : initial === caption;
    if (toggle) input.checked = initial === true;
    if (type === "switch") input.setAttribute("role", "switch");
    input.setAttribute("aria-label", caption);
    item.append(input, element("span", caption));
    if (toggle && field.required) item.append(element("span", " *", "required"));
    items.append(item);
    return input;
  });
  if (toggle) group.append(...items.children);
  else group.append(items);
  return () => {
    if (toggle) return inputs[0].checked;
    const selected = inputs.filter((c) => c.checked).map((c) => c.value);
    return type === "multi" ? selected : selected[0];
  };
}

function dateRange(field: Field, group: HTMLElement, zh: boolean): ReadAnswer {
  const pair = element("div", undefined, "dates");
  const inputs = (zh ? ["開始", "結束"] : ["From", "To"]).map((suffix, i) => {
    const input = element("input");
    input.type = "date";
    input.max = "9999-12-31";
    input.value = Array.isArray(field.initial) ? field.initial[i] : "";
    input.setAttribute("aria-label", `${field.label} ${suffix}`);
    const item = element("label", suffix);
    item.append(input);
    pair.append(item);
    return input;
  });
  group.append(pair);
  return () => (inputs.some((c) => c.value) ? inputs.map((c) => c.value) : undefined);
}

function control(field: Field, title: HTMLElement, zh: boolean): Control {
  if (field.type === "select") {
    const select = element("select");
    select.add(new Option(zh ? "請選擇" : "Choose…", ""));
    for (const name of field.options ?? []) select.add(new Option(name, name));
    select.value = String(field.initial ?? "");
    return select;
  }
  if (field.type === "textarea") {
    const area = element("textarea");
    area.maxLength = 1000;
    area.rows = 3;
    area.value = String(field.initial ?? "");
    return area;
  }
  return scalar(field, title);
}

function mount(field: Field, key: string, group: HTMLElement, title: HTMLElement, zh: boolean): ReadAnswer {
  const { type } = field;
  if (["radio", "multi", "checkbox", "switch"].includes(type)) return choices(field, key, group, title);
  if (type === "dateRange") return dateRange(field, group, zh);
  const input = control(field, title, zh);
  input.setAttribute("aria-label", field.label);
  group.append(input);
  if (type === "number" || type === "slider") return () => (input.value ? Number(input.value) : undefined);
  return () => input.value.trim() || undefined;
}

function issue(field: Field, controls: Control[], value: Answer, zh: boolean) {
  const invalid = controls.find((c) => !c.validity.valid);
  if (invalid) return invalid.validationMessage;
  return answerIssue(field, value, zh);
}

// Keep model strings out of IDs, names, selectors, element names and URLs.
export function makeField(field: Field, index: number, zh: boolean) {
  const group = element("fieldset");
  const title = element("legend", field.label);
  if (field.required) title.append(element("span", " *", "required"));
  group.append(title);
  const key = `field-${index}`;
  const read = mount(field, key, group, title, zh);
  const error = element("small", undefined, "issue");
  error.id = `${key}-error`;
  group.append(error);
  const controls = [...group.querySelectorAll<Control>("input, select, textarea")];
  for (const input of controls) {
    input.setAttribute("aria-describedby", error.id);
    if (field.required && field.type !== "multi" && field.type !== "slider")
      input.setAttribute("aria-required", "true");
    input.autocomplete = "off";
  }
  function validate(show: boolean) {
    const value = read();
    const problem = issue(field, controls, value, zh);
    if (show || error.textContent || controls.some((c) => !c.validity.valid)) {
      error.textContent = problem;
      for (const input of controls) input.setAttribute("aria-invalid", String(Boolean(problem)));
    }
    return { value, valid: !problem };
  }
  group.addEventListener("focusout", (event) => {
    // Do not move an action button under the pointer between down and click.
    if (event.relatedTarget instanceof HTMLButtonElement) return;
    if (!group.contains(event.relatedTarget as Node | null)) validate(true);
  });
  return { group, validate, focus: () => controls[0].focus() };
}
