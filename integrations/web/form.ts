import { type FormSpec, initialAnswers, isChinese, reviewMessage } from "../shared/form.ts";
import { calculate, growthIssue } from "../shared/preview.ts";
import { makeField } from "./controls.ts";
import { element, trend } from "./report.ts";

export type Send = (message: string) => Promise<boolean>;

function button(label: string, action: () => void, primary = false) {
  const node = element("button", label, primary ? "primary" : undefined);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

export function renderForm(form: FormSpec, send?: Send) {
  const zh = isChinese(form);
  const defaults = initialAnswers(form);
  const panel = element("div", undefined, "interactive");
  panel.lang = zh ? "zh-Hant" : "en";
  panel.append(element("h1", form.title));
  const editor = element("div");
  editor.setAttribute("role", "form");
  editor.setAttribute("aria-label", form.title);
  const review = element("div");
  review.hidden = true;
  panel.append(editor, review);
  const fields = form.fields.map((field, index) => makeField({ ...field, initial: defaults[index] }, index, zh));
  const controls = element("div", undefined, "fields");
  controls.append(...fields.map((field) => field.group));
  const note = element(
    "small",
    zh
      ? "填寫時只在卡片內處理。請勿輸入密碼、證件或其他敏感資料。"
      : "Edits stay in this card until you send. Do not enter secrets or sensitive data.",
  );
  const preview = element("div", undefined, "preview");
  const status = element("small", undefined, "issue");
  status.setAttribute("role", "alert");
  const actions = element("div", undefined, "actions");
  editor.append(note, controls, preview, status, actions);

  function update(showErrors: boolean) {
    status.textContent = "";
    const inputs = fields.map((field) => field.validate(showErrors));
    const invalid = inputs.findIndex((input) => !input.valid);
    const answers = inputs.map((input) => input.value);
    if (invalid !== -1) {
      preview.replaceChildren();
      if (showErrors) {
        status.textContent = zh ? "請先修正標示的欄位。" : "Check the highlighted fields.";
        fields[invalid].focus();
      }
      return;
    }
    const result = form.preview && calculate(form.preview, answers, zh);
    if (form.preview && !result) {
      preview.replaceChildren(element("p", growthIssue(zh), "issue"));
      return;
    }
    if (result) {
      preview.replaceChildren(element("h2", result.heading));
      if (result.line) preview.append(trend(result.line, result.total));
    }
    if (showErrors) return reviewMessage(form, answers, result?.summary, zh);
  }

  function inspect() {
    const text = update(true);
    if (!text) return;
    editor.hidden = true;
    review.hidden = false;
    const heading = element("h2", zh ? "確認要傳回對話的完整訊息" : "Review the full message for this chat");
    heading.tabIndex = -1;
    const body = element("textarea");
    body.readOnly = true;
    body.value = text;
    body.rows = Math.min(12, text.split("\n").length + 2);
    body.setAttribute("aria-label", heading.textContent ?? "");
    const result = element("p");
    result.setAttribute("role", "status");
    const buttons = element("div", undefined, "actions");
    const edit = button(zh ? "返回修改" : "Edit", () => {
      review.hidden = true;
      editor.hidden = false;
      review.replaceChildren();
      inspectButton.focus();
    });
    const manual = zh ? "請複製上方內容，貼回對話。" : "Copy the text above and paste it into the chat.";
    const select = button(zh ? "選取全文" : "Select all", () => {
      body.focus();
      body.select();
    });
    buttons.append(edit, select);
    if (send) {
      const submit = button(
        zh ? "送到對話" : "Send to chat",
        async () => {
          if (submit.disabled || !panel.isConnected) return;
          submit.disabled = true;
          edit.disabled = true;
          result.textContent = zh ? "正在送出…" : "Sending…";
          try {
            if (await send(text)) {
              result.textContent = zh
                ? "已交給聊天介面。若訊息仍在輸入框或等待核准，請在對話中確認送出。"
                : "The chat accepted your message. If it’s still in the input box or awaiting approval, confirm it there.";
              return;
            }
            result.textContent =
              (zh
                ? "聊天介面未接受訊息。若輸入框已有草稿，請先保留草稿。"
                : "Chat declined the message. Save any existing draft first. ") + manual;
          } catch {
            result.textContent =
              (zh
                ? "無法確認送出結果。先查看對話和輸入框，若兩處都沒有，"
                : "Delivery unknown. Check the conversation and input box first. If missing, ") + manual;
          }
          edit.disabled = false;
        },
        true,
      );
      buttons.append(submit);
    } else result.textContent = (zh ? "此介面不支援直接傳送。" : "Direct submission unavailable. ") + manual;
    review.replaceChildren(heading, body, result, buttons);
    heading.focus();
  }

  const inspectButton = button(zh ? "預覽送出內容" : "Review answers", inspect, true);
  actions.append(
    button(zh ? "重設" : "Reset", () => {
      const fresh = renderForm(form, send);
      panel.replaceWith(fresh);
      fresh.querySelector<HTMLElement>("fieldset input, fieldset select, fieldset textarea")?.focus();
    }),
    inspectButton,
  );
  controls.addEventListener("input", () => update(false));
  update(false);
  return panel;
}
